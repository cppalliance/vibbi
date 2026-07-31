//! The vibbi Tauri application binary.
//!
//! Boots the `WebView2` window and exposes the typed command surface. The
//! command layer stays thin: it delegates to the `vibbi-*` crates and maps their
//! typed errors to strings at the IPC boundary so no panic crosses into the
//! frontend. The multi-root workspace lives in managed state behind a lock, and
//! a `notify` watcher per root streams change events to the frontend.

// On Windows, prevent a console window from opening alongside the app in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod browser;
mod chat;
mod lsp;
mod terminal;

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_specta::Event;
use vibbi_core::AppInfo;
use vibbi_fs::git::{GitBlameHunk, GitError, GitLineChange, GitStatusEntry};
use vibbi_fs::search::{SearchOptions, SearchResults};
use vibbi_fs::watcher::{ChangeEvent, RootWatcher};
use vibbi_fs::workspace::{self, DirEntry, Workspace, WorkspaceRoot};

use crate::browser::BrowserManager;
use crate::chat::ChatManager;
use crate::lsp::LspManager;
use crate::terminal::TerminalManager;

/// The typed filesystem-change event carried to the frontend.
///
/// A transparent newtype over [`ChangeEvent`] (which lives in `vibbi-fs` and so
/// cannot itself derive [`tauri_specta::Event`]); serde flattens it away, so the
/// wire payload is exactly the inner [`ChangeEvent`]. `event_name` pins the wire
/// name so it is unchanged from earlier milestones.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
#[serde(transparent)]
#[tauri_specta(event_name = "workspace://fs-change")]
pub(crate) struct FsChangeEvent(pub(crate) ChangeEvent);

/// The label of the main application window and its UI webview.
///
/// Navigation-state events target this label so they reach the app UI and never
/// the isolated browser webviews, which carry their panel ids as labels.
const MAIN_WINDOW_LABEL: &str = "main";

/// The application's shared, mutable workspace state.
///
/// The [`Workspace`] holds the permitted roots and the validated filesystem
/// operations; `watchers` keeps one live [`RootWatcher`] per root, keyed by the
/// root's canonical path, so a removed root's watch is dropped with its entry.
/// Both sit behind a `std::sync::Mutex`: the critical sections are short and
/// synchronous, and no guard is ever held across an `.await`.
struct AppState {
    workspace: Mutex<Workspace>,
    watchers: Mutex<HashMap<String, RootWatcher>>,
}

/// The message returned when a state lock is poisoned by a panicked holder.
fn lock_poisoned() -> String {
    "workspace state lock was poisoned".to_owned()
}

/// Starts a `notify` watcher on `root` that emits each change to the frontend.
///
/// Returns `None` (after logging) if the watcher cannot be started, so a failed
/// watch degrades to "no live updates for this root" rather than failing the
/// whole add.
fn watch_root(app: &AppHandle, root: &Path) -> Option<RootWatcher> {
    let handle = app.clone();
    match RootWatcher::new(root, move |event: ChangeEvent| {
        let _ = FsChangeEvent(event).emit(&handle);
    }) {
        Ok(watcher) => Some(watcher),
        Err(err) => {
            eprintln!("vibbi: failed to watch {}: {err}", root.display());
            None
        }
    }
}

/// Returns the application identity (name and version) to the frontend.
///
/// # Errors
/// Currently infallible, but returns `Result<_, String>` so the IPC contract
/// stays stable as real failure modes are introduced in later milestones.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::unnecessary_wraps,
    reason = "IPC commands return Result by contract; failure modes arrive in later milestones"
)]
fn app_version() -> Result<AppInfo, String> {
    Ok(AppInfo::current())
}

/// Persists the serialized Dockview `layout` to the application config directory.
///
/// # Errors
/// Returns a message if the config directory cannot be resolved or the layout
/// cannot be written.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle and deserialized arguments by value"
)]
fn save_layout(app: AppHandle, layout: String) -> Result<(), String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::layout::save_layout(&config_dir, &layout).map_err(|e| e.to_string())
}

/// Loads the persisted Dockview layout from the application config directory.
///
/// Returns `Ok(None)` when nothing has been saved yet.
///
/// # Errors
/// Returns a message if the config directory cannot be resolved or an existing
/// layout file cannot be read.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle by value"
)]
fn load_layout(app: AppHandle) -> Result<Option<String>, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::layout::load_layout(&config_dir).map_err(|e| e.to_string())
}

/// Persists the serialized user `settings` JSON to the application config directory.
///
/// The payload is opaque frontend state (currently the selected theme); the
/// backend stores it verbatim, so a new preference needs no backend change.
///
/// # Errors
/// Returns a message if the config directory cannot be resolved or the settings
/// cannot be written.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle and deserialized arguments by value"
)]
fn save_settings(app: AppHandle, settings: String) -> Result<(), String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::settings::save_settings(&config_dir, &settings).map_err(|e| e.to_string())
}

/// Loads the persisted user settings from the application config directory.
///
/// Returns `Ok(None)` when nothing has been saved yet, so the frontend falls
/// back to its built-in defaults.
///
/// # Errors
/// Returns a message if the config directory cannot be resolved or an existing
/// settings file cannot be read.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle by value"
)]
fn load_settings(app: AppHandle) -> Result<Option<String>, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::settings::load_settings(&config_dir).map_err(|e| e.to_string())
}

/// Returns the current set of workspace roots.
///
/// # Errors
/// Returns a message if the workspace state lock is poisoned.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive managed State by value"
)]
fn list_roots(state: State<'_, AppState>) -> Result<Vec<WorkspaceRoot>, String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    Ok(workspace.roots())
}

/// Lists the immediate entries of the directory at `path`.
///
/// `path` is validated against the permitted roots before the directory is
/// read; a path outside every root is rejected.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated listing
/// fails (path escapes the roots, is not a directory, or cannot be read).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn list_dir(state: State<'_, AppState>, path: String) -> Result<Vec<DirEntry>, String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .list_dir(Path::new(&path))
        .map_err(|e| e.to_string())
}

/// Reads the file at `path` to a string.
///
/// `path` is validated against the permitted roots before the file is read.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated read
/// fails (path escapes the roots or cannot be read).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn read_file(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .read_file(Path::new(&path))
        .map_err(|e| e.to_string())
}

/// Reads the image file at `path` and returns it as a `data:` URI for the
/// Markdown preview to display inline.
///
/// `path` is validated against the permitted roots before the file is read, so
/// a preview can only load images that live inside an open workspace root. The
/// media type is inferred from the extension; an unrecognized extension falls
/// back to `application/octet-stream` (which a browser will refuse to render as
/// an image, failing safe rather than mislabeling content).
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated read
/// fails (path escapes the roots or cannot be read).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn read_image_data_uri(state: State<'_, AppState>, path: String) -> Result<String, String> {
    use base64::Engine as _;

    let bytes = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace
            .read_file_bytes(Path::new(&path))
            .map_err(|e| e.to_string())?
    };
    let media_type = image_media_type(Path::new(&path));
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{media_type};base64,{encoded}"))
}

/// The image media type for a path's extension, defaulting to
/// `application/octet-stream` for anything unrecognized so an unknown file is
/// never mislabeled as a renderable image.
fn image_media_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("ico") => "image/x-icon",
        Some("avif") => "image/avif",
        _ => "application/octet-stream",
    }
}

/// Writes `contents` to the file at `path`, creating or truncating it.
///
/// `path` is validated against the permitted roots before the file is written;
/// a write whose resolved location escapes every root is rejected.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated write
/// fails (path escapes the roots or cannot be written).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path and contents arguments to owned Strings"
)]
fn write_file(state: State<'_, AppState>, path: String, contents: String) -> Result<(), String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .write_file(Path::new(&path), &contents)
        .map_err(|e| e.to_string())
}

/// Creates an empty file at `path`, failing if it already exists.
///
/// `path` is validated against the permitted roots before the file is created.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated create
/// fails (path escapes the roots, the file exists, or it cannot be created).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn create_file(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .create_file(Path::new(&path))
        .map_err(|e| e.to_string())
}

/// Creates a directory at `path`, failing if it already exists.
///
/// `path` is validated against the permitted roots before the directory is
/// created.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated create
/// fails (path escapes the roots, the directory exists, or it cannot be made).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn create_dir(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .create_dir(Path::new(&path))
        .map_err(|e| e.to_string())
}

/// Renames the entry at `from` to `to`; both are validated against the roots.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated rename
/// fails (either path escapes the roots, `to` exists, or the rename fails).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path arguments to owned Strings"
)]
fn rename_path(state: State<'_, AppState>, from: String, to: String) -> Result<(), String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .rename(Path::new(&from), Path::new(&to))
        .map_err(|e| e.to_string())
}

/// Moves the entry at `path` to the OS trash / recycle bin.
///
/// `path` is validated against the permitted roots before it is removed. The
/// entry goes to the trash rather than being unlinked, so the delete is
/// recoverable.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated delete
/// fails (path escapes the roots, or the trash operation fails).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn delete_to_trash(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    workspace
        .delete_to_trash(Path::new(&path))
        .map_err(|e| e.to_string())
}

/// Searches `query` across every permitted workspace root.
///
/// The current root set is cloned and the lock released before the search runs,
/// so a long search never blocks other filesystem commands. Every path in the
/// results sits inside a permitted root.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the search fails
/// (an invalid pattern or glob, or a file that cannot be read).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the query and options arguments by value"
)]
fn search_workspace(
    state: State<'_, AppState>,
    query: String,
    options: SearchOptions,
) -> Result<SearchResults, String> {
    let roots = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.root_paths()
    };
    vibbi_fs::search::search_paths(&roots, &query, &options).map_err(|e| e.to_string())
}

/// Lists every file across the permitted workspace roots for quick-open.
///
/// The current root set is cloned and the lock released before the walk runs,
/// so enumerating a large tree never blocks other filesystem commands. Each
/// returned path sits inside a permitted root, with hidden and gitignored files
/// skipped, and the total is capped to bound the walk.
///
/// # Errors
/// Returns a message if the workspace state lock is poisoned.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive managed State by value"
)]
fn list_files(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let roots = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.root_paths()
    };
    Ok(vibbi_fs::files::list_files(&roots, None))
}

/// Diffs the editor `content` of the file at `path` against its git HEAD blob,
/// returning the changed line runs for the gutter change bars.
///
/// `path` is validated against the permitted roots before the repository is
/// touched. A file outside any git repository yields no changes (an empty list)
/// rather than an error, so the gutter is simply absent there.
///
/// # Errors
/// Returns a message if the state lock is poisoned, the path escapes the roots,
/// or the diff fails for a reason other than "not a repository".
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path and content arguments to owned Strings"
)]
fn git_diff(
    state: State<'_, AppState>,
    path: String,
    content: String,
) -> Result<Vec<GitLineChange>, String> {
    let resolved = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.resolve(Path::new(&path)).map_err(|e| e.to_string())?
    };
    match vibbi_fs::git::diff_against_head(&resolved, &content) {
        Ok(changes) => Ok(changes),
        // A file not under git is normal, not an error: show no gutter.
        Err(GitError::NotARepository) => Ok(Vec::new()),
        Err(err) => Err(err.to_string()),
    }
}

/// Stages the changes under each open workspace root and commits them with
/// `message` (a "commit all" scoped to what the Source Control view shows).
///
/// Every root is committed in its own repository, so a multi-repo or multi-root
/// workspace commits everything listed rather than only the first repo; a root
/// with no changes is skipped. Fails only if nothing anywhere had changes.
///
/// # Errors
/// Returns a message if the state lock is poisoned, no folder is open, nothing
/// had changes to commit, or a commit fails (blank message, unset git identity,
/// a repository mid-operation, or a libgit2 error).
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the message argument to an owned String"
)]
fn git_commit(state: State<'_, AppState>, message: String) -> Result<(), String> {
    let roots = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.root_paths()
    };
    if roots.is_empty() {
        return Err("no folder is open".to_owned());
    }
    let mut committed = false;
    for root in &roots {
        match vibbi_fs::git::commit(root, &message) {
            Ok(()) => committed = true,
            // A root with no changes (or not a repo) is skipped; other failures
            // stop the whole commit and are reported.
            Err(
                vibbi_fs::git::GitError::NothingToCommit | vibbi_fs::git::GitError::NotARepository,
            ) => {}
            Err(err) => return Err(err.to_string()),
        }
    }
    if committed {
        Ok(())
    } else {
        Err(vibbi_fs::git::GitError::NothingToCommit.to_string())
    }
}

/// Stages the file at `path` (adds it to the git index), for the Source Control
/// view's per-file stage action.
///
/// `path` is validated against the permitted roots before the repository is
/// touched.
///
/// # Errors
/// Returns a message if the state lock is poisoned, the path escapes the roots,
/// or staging fails.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn git_stage(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let resolved = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.resolve(Path::new(&path)).map_err(|e| e.to_string())?
    };
    vibbi_fs::git::stage(&resolved).map_err(|e| e.to_string())
}

/// Unstages the file at `path` (resets its index entry to HEAD), for the Source
/// Control view's per-file unstage action.
///
/// `path` is validated against the permitted roots before the repository is
/// touched.
///
/// # Errors
/// Returns a message if the state lock is poisoned, the path escapes the roots,
/// or unstaging fails.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn git_unstage(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let resolved = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.resolve(Path::new(&path)).map_err(|e| e.to_string())?
    };
    vibbi_fs::git::unstage(&resolved).map_err(|e| e.to_string())
}

/// Commits the currently staged changes (the index) across the open roots with
/// `message`, without staging anything first - the Source Control "Commit" when
/// there are staged changes (as opposed to [`git_commit`]'s stage-all).
///
/// # Errors
/// Returns a message if the state lock is poisoned, no folder is open, nothing
/// was staged anywhere, or a commit fails.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the message argument to an owned String"
)]
fn git_commit_staged(state: State<'_, AppState>, message: String) -> Result<(), String> {
    let roots = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.root_paths()
    };
    if roots.is_empty() {
        return Err("no folder is open".to_owned());
    }
    let mut committed = false;
    for root in &roots {
        match vibbi_fs::git::commit_index(root, &message) {
            Ok(()) => committed = true,
            Err(
                vibbi_fs::git::GitError::NothingToCommit | vibbi_fs::git::GitError::NotARepository,
            ) => {}
            Err(err) => return Err(err.to_string()),
        }
    }
    if committed {
        Ok(())
    } else {
        Err(vibbi_fs::git::GitError::NothingToCommit.to_string())
    }
}

/// Blames the file at `path`, returning per-line-run commit attribution for the
/// editor's current-line blame annotation.
///
/// `path` is validated against the permitted roots before the repository is
/// touched. A file outside a repository or not tracked yields an empty list.
///
/// # Errors
/// Returns a message if the state lock is poisoned, the path escapes the roots,
/// or the blame fails for a reason other than "not a repository".
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn git_blame(state: State<'_, AppState>, path: String) -> Result<Vec<GitBlameHunk>, String> {
    let resolved = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.resolve(Path::new(&path)).map_err(|e| e.to_string())?
    };
    match vibbi_fs::git::blame(&resolved) {
        Ok(hunks) => Ok(hunks),
        Err(GitError::NotARepository) => Ok(Vec::new()),
        Err(err) => Err(err.to_string()),
    }
}

/// Discards the working-tree changes to the file at `path`: an untracked file
/// is moved to the OS trash; a tracked file is reverted to its HEAD contents.
///
/// `path` is validated against the permitted roots before the repository is
/// touched. This is destructive (a tracked file's uncommitted edits are lost),
/// so the frontend confirms first.
///
/// # Errors
/// Returns a message if the state lock is poisoned, the path escapes the roots,
/// or the discard fails.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn git_discard(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let resolved = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.resolve(Path::new(&path)).map_err(|e| e.to_string())?
    };
    vibbi_fs::git::discard(&resolved).map_err(|e| e.to_string())
}

/// Returns the committed (HEAD) contents of the file at `path` for the Source
/// Control diff view, or `None` when it is untracked or not in a repository.
///
/// `path` is validated against the permitted roots before the repository is
/// touched.
///
/// # Errors
/// Returns a message if the state lock is poisoned, the path escapes the roots,
/// or reading the HEAD blob fails for a reason other than "not a repository".
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri deserializes the path argument to an owned String"
)]
fn git_head_file(state: State<'_, AppState>, path: String) -> Result<Option<String>, String> {
    let resolved = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.resolve(Path::new(&path)).map_err(|e| e.to_string())?
    };
    match vibbi_fs::git::head_file(&resolved) {
        Ok(content) => Ok(content),
        Err(GitError::NotARepository) => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

/// Lists the changed files across the workspace's git repositories for the
/// Source Control view.
///
/// The current root set is cloned and the lock released before the status runs,
/// so scanning a large repository never blocks other filesystem commands. Every
/// returned path sits inside a permitted root; roots outside any repository
/// contribute nothing.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if reading a
/// repository's status fails.
#[tauri::command]
#[specta::specta]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive managed State by value"
)]
fn git_status(state: State<'_, AppState>) -> Result<Vec<GitStatusEntry>, String> {
    let roots = {
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        workspace.root_paths()
    };
    vibbi_fs::git::status(&roots).map_err(|e| e.to_string())
}

/// Opens a folder picker and adds the chosen folder as a workspace root.
///
/// A cancelled picker leaves the workspace unchanged. On success the new root's
/// watcher is started and the updated root set is persisted, then returned.
///
/// # Errors
/// Returns a message if the picker fails, the chosen path is not a usable root,
/// the state lock is poisoned, or the updated roots cannot be persisted.
#[tauri::command]
#[specta::specta]
async fn add_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<WorkspaceRoot>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |picked| {
        let _ = tx.send(picked);
    });
    let picked = rx.await.map_err(|e| e.to_string())?;
    let Some(file_path) = picked else {
        // The picker was cancelled: report the roots as they stand.
        let workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
        return Ok(workspace.roots());
    };
    let path = file_path.into_path().map_err(|e| e.to_string())?;

    let mut workspace = state.workspace.lock().map_err(|_| lock_poisoned())?;
    let root = workspace.add_root(&path).map_err(|e| e.to_string())?;

    let mut watchers = state.watchers.lock().map_err(|_| lock_poisoned())?;
    if !watchers.contains_key(&root.path) {
        if let Some(watcher) = watch_root(&app, &path) {
            watchers.insert(root.path.clone(), watcher);
        }
    }
    drop(watchers);

    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    workspace::save_roots(&config_dir, &workspace).map_err(|e| e.to_string())?;
    Ok(workspace.roots())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("fatal: failed to launch vibbi: {error}");
        std::process::exit(1);
    }
}

/// Builds the `tauri-specta` builder over the whole command and event surface.
///
/// This is the single registration point: every `#[tauri::command]` and every
/// emitted event is listed here, so the invoke handler, the mounted events, and
/// the generated TypeScript bindings can never disagree. Registration on this
/// builder does not widen who can call a command: the `build.rs` `AppManifest`
/// still gates each command behind an `allow-<command>` permission that only the
/// `main`-scoped capability grants, so the browser child webviews reach nothing.
///
/// Error handling is set to [`ErrorHandlingMode::Throw`](tauri_specta::ErrorHandlingMode)
/// so a failed command rejects the frontend promise (matching the existing
/// `try`/`catch` services), and 64-bit integer ids are exported as `number`.
fn specta_builder() -> tauri_specta::Builder<tauri::Wry> {
    tauri_specta::Builder::<tauri::Wry>::new()
        .commands(tauri_specta::collect_commands![
            app_version,
            save_layout,
            load_layout,
            save_settings,
            load_settings,
            list_roots,
            list_dir,
            read_file,
            read_image_data_uri,
            write_file,
            create_file,
            create_dir,
            rename_path,
            delete_to_trash,
            add_folder,
            search_workspace,
            list_files,
            git_diff,
            git_status,
            git_head_file,
            git_commit,
            git_discard,
            git_blame,
            git_stage,
            git_unstage,
            git_commit_staged,
            browser::browser_create,
            browser::browser_destroy,
            browser::browser_navigate,
            browser::browser_back,
            browser::browser_forward,
            browser::browser_reload,
            browser::browser_stop,
            browser::browser_set_bounds,
            browser::browser_set_visible,
            browser::browser_set_zoom,
            browser::browser_eval,
            browser::browser_dom_snapshot,
            browser::browser_click,
            browser::browser_type,
            browser::browser_screenshot,
            terminal::terminal_list_profiles,
            terminal::terminal_create,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_close,
            chat::chat_send,
            chat::chat_cancel,
            chat::chat_get_config,
            chat::chat_set_model,
            ai::ai_complete,
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
        ])
        .events(tauri_specta::collect_events![
            FsChangeEvent,
            browser::NavStateEvent,
            terminal::TerminalOutput,
            chat::ChatDelta,
            lsp::LspMessage,
        ])
        .error_handling(tauri_specta::ErrorHandlingMode::Throw)
        .dangerously_cast_bigints_to_number()
}

/// Exports the TypeScript bindings to `ui/src/bindings.ts` and returns the
/// written source, keeping the checked-in file from drifting from the Rust
/// command and event surface.
///
/// The path is resolved from `CARGO_MANIFEST_DIR` so it is stable regardless of
/// the working directory. Debug-only: the checked-in file is the release
/// artifact and is never rewritten from a release build.
///
/// # Errors
/// Returns a message if the bindings cannot be generated or written, or the
/// written file cannot be read back.
#[cfg(debug_assertions)]
fn export_bindings() -> Result<String, String> {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/src/bindings.ts");
    specta_builder()
        .export(specta_typescript::Typescript::default(), &path)
        .map_err(|e| e.to_string())?;
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Builds and runs the Tauri application.
///
/// # Errors
/// Returns any error raised while constructing the Tauri context or running the
/// event loop.
fn run() -> tauri::Result<()> {
    let builder = specta_builder();

    // Keep the checked-in TypeScript bindings fresh on every debug run; a
    // failure here is non-fatal (the drift test is the hard guard).
    #[cfg(debug_assertions)]
    if let Err(error) = export_bindings() {
        eprintln!("vibbi: failed to export TypeScript bindings: {error}");
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // The updater checks a signed release feed and installs an update; the
        // process plugin lets the frontend relaunch after one is applied. Both
        // register their commands, but - like every app command - those are
        // reachable only from the `main`-scoped capability, so the isolated
        // browser child webviews still reach nothing.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Routes external chat links to the system browser (opener command),
        // reachable only from the `main`-scoped capability like every other
        // command, so the isolated browser child webviews still reach nothing.
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(builder.invoke_handler())
        .setup(move |app| {
            // Register the typed events before anything can emit one.
            builder.mount_events(app);

            let handle = app.handle().clone();
            let mut workspace = Workspace::new();
            let mut watchers = HashMap::new();

            // Restore previously opened roots and start a watcher for each.
            if let Ok(config_dir) = handle.path().app_config_dir() {
                if let Ok(paths) = workspace::load_roots(&config_dir) {
                    for path in paths {
                        if let Ok(root) = workspace.add_root(&path) {
                            if let Some(watcher) = watch_root(&handle, &path) {
                                watchers.insert(root.path.clone(), watcher);
                            }
                        }
                    }
                }
            }

            app.manage(AppState {
                workspace: Mutex::new(workspace),
                watchers: Mutex::new(watchers),
            });
            app.manage(BrowserManager::new());
            app.manage(TerminalManager::new());
            app.manage(ChatManager::new());
            app.manage(LspManager::new());
            Ok(())
        })
        .build(tauri::generate_context!())?
        // Reap every live PTY on exit as a backstop against a leaked shell child
        // or reader thread, then let the process wind down.
        .run(|handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(manager) = handle.try_state::<TerminalManager>() {
                    manager.shutdown_all();
                }
                // Abort any in-flight chat stream so its task and HTTP response
                // never outlive the app.
                if let Some(manager) = handle.try_state::<ChatManager>() {
                    manager.shutdown_all();
                }
                // Terminate any live language servers so no server child or
                // reader thread outlives the app.
                if let Some(manager) = handle.try_state::<LspManager>() {
                    manager.shutdown_all();
                }
            }
        });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The complete command surface registered on [`specta_builder`]. Every
    /// `#[tauri::command]` fed to `collect_commands!` must be listed here; a
    /// command dropped from the builder makes the coverage assertion below fail,
    /// so the typed frontend surface cannot silently lose a command.
    const ALL_COMMANDS: [&str; 54] = [
        "app_version",
        "save_layout",
        "load_layout",
        "save_settings",
        "load_settings",
        "list_roots",
        "list_dir",
        "read_file",
        "read_image_data_uri",
        "write_file",
        "create_file",
        "create_dir",
        "rename_path",
        "delete_to_trash",
        "add_folder",
        "search_workspace",
        "list_files",
        "git_diff",
        "git_status",
        "git_head_file",
        "git_commit",
        "git_discard",
        "git_blame",
        "git_stage",
        "git_unstage",
        "git_commit_staged",
        "browser_create",
        "browser_destroy",
        "browser_navigate",
        "browser_back",
        "browser_forward",
        "browser_reload",
        "browser_stop",
        "browser_set_bounds",
        "browser_set_visible",
        "browser_set_zoom",
        "browser_eval",
        "browser_dom_snapshot",
        "browser_click",
        "browser_type",
        "browser_screenshot",
        "terminal_list_profiles",
        "terminal_create",
        "terminal_write",
        "terminal_resize",
        "terminal_close",
        "chat_send",
        "chat_cancel",
        "chat_get_config",
        "chat_set_model",
        "ai_complete",
        "lsp_start",
        "lsp_send",
        "lsp_stop",
    ];

    /// Known image extensions map to their media type (case-insensitively), and
    /// anything unrecognized falls back to `application/octet-stream` so an
    /// unknown file is never mislabeled as a renderable image.
    #[test]
    fn image_media_type_maps_extensions_and_defaults_safely() {
        assert_eq!(image_media_type(Path::new("a.png")), "image/png");
        assert_eq!(image_media_type(Path::new("photo.JPG")), "image/jpeg");
        assert_eq!(image_media_type(Path::new("d.jpeg")), "image/jpeg");
        assert_eq!(image_media_type(Path::new("v.svg")), "image/svg+xml");
        assert_eq!(image_media_type(Path::new("x.webp")), "image/webp");
        assert_eq!(
            image_media_type(Path::new("notes.txt")),
            "application/octet-stream"
        );
        assert_eq!(
            image_media_type(Path::new("noextension")),
            "application/octet-stream"
        );
    }

    /// Generates the TypeScript bindings into a throwaway temp file and returns
    /// the written source, without touching the checked-in `ui/src/bindings.ts`.
    ///
    /// `tauri-specta`'s exporter only writes to a path, so a per-call-unique file
    /// under the system temp dir stands in for an in-memory string; it is removed
    /// once read back. Nothing under the source tree is created or mutated.
    fn generate_bindings_source() -> String {
        use std::sync::atomic::{AtomicU64, Ordering};

        // A per-call counter keeps parallel test threads off the same temp path.
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let unique = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "vibbi-bindings-{}-{unique}.ts",
            std::process::id()
        ));

        specta_builder()
            .export(specta_typescript::Typescript::default(), &path)
            .expect("exporting TypeScript bindings should succeed");
        let source = std::fs::read_to_string(&path)
            .expect("reading generated TypeScript bindings should succeed");
        let _ = std::fs::remove_file(&path);
        source
    }

    /// The freshly generated bindings must contain every registered command, so
    /// dropping any command from [`specta_builder`] fails here and the typed
    /// frontend surface cannot silently lose a command.
    #[test]
    fn typescript_bindings_cover_the_whole_command_surface() {
        let ts = generate_bindings_source();
        for command in ALL_COMMANDS {
            assert!(
                ts.contains(&format!("\"{command}\"")),
                "generated bindings are missing command `{command}`"
            );
        }
    }

    /// The checked-in `ui/src/bindings.ts` must match the freshly generated
    /// output, so an out-of-date committed file fails CI. This reads the
    /// committed file and compares (it never overwrites it), leaving the working
    /// tree clean. Regenerate the file on purpose via the debug-time export in
    /// `run()` (see [`export_bindings`]).
    #[test]
    fn checked_in_typescript_bindings_are_up_to_date() {
        let generated = generate_bindings_source();
        let committed_path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/src/bindings.ts");
        let committed = std::fs::read_to_string(&committed_path)
            .expect("reading committed ui/src/bindings.ts should succeed");
        assert_eq!(
            committed, generated,
            "ui/src/bindings.ts is out of date with the Rust command surface; \
             regenerate it with a debug build/run of vibbi-app"
        );
    }
}
