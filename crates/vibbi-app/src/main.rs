//! The vibbi Tauri application binary.
//!
//! Boots the `WebView2` window and exposes the typed command surface. The
//! command layer stays thin: it delegates to the `vibbi-*` crates and maps their
//! typed errors to strings at the IPC boundary so no panic crosses into the
//! frontend. The multi-root workspace lives in managed state behind a lock, and
//! a `notify` watcher per root streams change events to the frontend.

// On Windows, prevent a console window from opening alongside the app in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod browser;
mod terminal;

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use vibbi_core::AppInfo;
use vibbi_fs::search::{SearchOptions, SearchResults};
use vibbi_fs::watcher::{ChangeEvent, RootWatcher};
use vibbi_fs::workspace::{self, DirEntry, Workspace, WorkspaceRoot};

use crate::browser::BrowserManager;
use crate::terminal::TerminalManager;

/// The Tauri event name carrying filesystem change events to the frontend.
const FS_CHANGE_EVENT: &str = "workspace://fs-change";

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
        let _ = handle.emit(FS_CHANGE_EVENT, event);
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
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle by value"
)]
fn load_layout(app: AppHandle) -> Result<Option<String>, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::layout::load_layout(&config_dir).map_err(|e| e.to_string())
}

/// Returns the current set of workspace roots.
///
/// # Errors
/// Returns a message if the workspace state lock is poisoned.
#[tauri::command]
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

/// Writes `contents` to the file at `path`, creating or truncating it.
///
/// `path` is validated against the permitted roots before the file is written;
/// a write whose resolved location escapes every root is rejected.
///
/// # Errors
/// Returns a message if the state lock is poisoned, or if the validated write
/// fails (path escapes the roots or cannot be written).
#[tauri::command]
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

/// Opens a folder picker and adds the chosen folder as a workspace root.
///
/// A cancelled picker leaves the workspace unchanged. On success the new root's
/// watcher is started and the updated root set is persisted, then returned.
///
/// # Errors
/// Returns a message if the picker fails, the chosen path is not a usable root,
/// the state lock is poisoned, or the updated roots cannot be persisted.
#[tauri::command]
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

/// Builds and runs the Tauri application.
///
/// # Errors
/// Returns any error raised while constructing the Tauri context or running the
/// event loop.
fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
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
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_version,
            save_layout,
            load_layout,
            list_roots,
            list_dir,
            read_file,
            write_file,
            add_folder,
            search_workspace,
            browser::browser_create,
            browser::browser_destroy,
            browser::browser_navigate,
            browser::browser_back,
            browser::browser_forward,
            browser::browser_reload,
            browser::browser_stop,
            browser::browser_set_bounds,
            browser::browser_set_visible,
            browser::browser_eval,
            browser::browser_dom_snapshot,
            browser::browser_click,
            browser::browser_type,
            browser::browser_screenshot,
            terminal::terminal_create,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_close
        ])
        .build(tauri::generate_context!())?
        // Reap every live PTY on exit as a backstop against a leaked shell child
        // or reader thread, then let the process wind down.
        .run(|handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(manager) = handle.try_state::<TerminalManager>() {
                    manager.shutdown_all();
                }
            }
        });
    Ok(())
}
