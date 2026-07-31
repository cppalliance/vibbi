//! Git integration for the editor's gutter change bars.
//!
//! Diffs a file's current buffer against its committed (HEAD) version and
//! reports which line runs were added, modified, or deleted, so the editor can
//! draw the change bars VS Code / Cursor show in the gutter. The diff is done
//! in-memory against the HEAD blob (never the on-disk file), so it reflects the
//! live, possibly-unsaved buffer.
//!
//! A file that is not inside a git repository, or a repository with no commits
//! yet, simply yields no changes (or all-added for a brand-new tracked path) -
//! the editor works the same with or without git.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use git2::{DiffHunk, Patch, Repository, Status, StatusOptions};
use serde::{Deserialize, Serialize};

/// How a run of lines changed relative to the file's HEAD version.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum GitChangeKind {
    /// Lines present in the buffer but not in HEAD.
    Added,
    /// Lines that differ from HEAD.
    Modified,
    /// Lines removed relative to HEAD (the run marks the adjacent buffer line).
    Deleted,
}

/// A contiguous run of changed lines, in 1-based buffer (new-file) line numbers.
///
/// `start` and `end` are inclusive. For [`GitChangeKind::Deleted`] the run is a
/// single line (`start == end`) adjacent to where lines were removed, since the
/// removed lines have no position in the buffer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct GitLineChange {
    /// The kind of change.
    pub kind: GitChangeKind,
    /// The 1-based first changed line.
    pub start: u32,
    /// The 1-based last changed line (inclusive).
    pub end: u32,
}

/// How a file has changed in the working tree relative to git HEAD, for the
/// Source Control view's changed-files list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum GitFileStatus {
    /// Tracked and changed.
    Modified,
    /// Newly staged (added to the index).
    Added,
    /// Removed.
    Deleted,
    /// Renamed or moved.
    Renamed,
    /// Present on disk but not tracked.
    Untracked,
    /// A merge conflict.
    Conflicted,
}

/// One changed file in the Source Control view: its absolute path (inside a
/// permitted root) and how it changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct GitStatusEntry {
    /// The absolute path of the changed file.
    pub path: String,
    /// How the file changed.
    pub status: GitFileStatus,
    /// Whether this change is staged (in the index, HEAD-vs-index) rather than
    /// unstaged (in the working tree, index-vs-workdir). A file changed in both
    /// contributes two entries, one of each - matching VS Code's Staged Changes
    /// and Changes groups.
    pub staged: bool,
}

/// One contiguous run of lines attributed to a single commit, for the editor's
/// current-line blame annotation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct GitBlameHunk {
    /// The 1-based first line of the run in the committed file.
    pub start_line: u32,
    /// How many consecutive lines the run covers.
    pub line_count: u32,
    /// The commit author's name.
    pub author: String,
    /// The author time, in Unix seconds.
    pub time: i64,
    /// The commit's one-line summary.
    pub summary: String,
    /// The abbreviated (8-char) commit id.
    pub commit: String,
}

/// Errors produced while diffing a file against HEAD.
///
/// Marked `#[non_exhaustive]` so new failure modes can be added later. The
/// foreign `git2::Error` is wrapped as a message and never exposed.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum GitError {
    /// The file is not inside a git repository (or the repo has no work tree).
    #[error("not in a git repository")]
    NotARepository,

    /// A libgit2 operation failed.
    #[error("git diff failed: {0}")]
    Git(String),

    /// A commit was attempted with a blank message.
    #[error("commit message is empty")]
    EmptyMessage,

    /// A commit was attempted with no staged changes.
    #[error("nothing to commit")]
    NothingToCommit,

    /// The committer identity is not configured (git user.name / user.email).
    #[error("git identity not set: {0}")]
    Signature(String),

    /// The repository is mid-merge/rebase/cherry-pick; committing here would
    /// drop that state, so it is refused (finish it from the command line).
    #[error("repository has an operation in progress; commit from the command line")]
    RepositoryBusy,

    /// Moving a discarded untracked file to the OS trash failed. Carries the
    /// trash backend's message; the foreign error type is not exposed.
    #[error("could not move to trash: {0}")]
    Trash(String),
}

impl From<git2::Error> for GitError {
    fn from(err: git2::Error) -> Self {
        GitError::Git(err.message().to_owned())
    }
}

/// Diffs `buffer` (the file's current editor content) against its HEAD version,
/// returning the changed line runs for the gutter.
///
/// The repository is discovered from `path`; a path outside any repository is
/// [`GitError::NotARepository`]. A file not tracked in HEAD (new, or an unborn
/// branch) diffs against an empty blob, so its lines come back as added.
///
/// # Errors
/// Returns [`GitError::NotARepository`] when `path` is not in a work tree, or
/// [`GitError::Git`] if the diff cannot be computed.
#[expect(
    clippy::similar_names,
    reason = "`path` (the file) and `patch` (its diff) are the natural names"
)]
pub fn diff_against_head(path: &Path, buffer: &str) -> Result<Vec<GitLineChange>, GitError> {
    let repo = Repository::discover(path).map_err(|_| GitError::NotARepository)?;
    let workdir = repo.workdir().ok_or(GitError::NotARepository)?;

    // Compare canonical paths so a verbatim (`\\?\`) Windows path from the
    // command layer still matches the repo's work-tree path. A file that does
    // not resolve under the work tree has no diff.
    let workdir_canon = workdir.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let Ok(path_canon) = path.canonicalize() else {
        return Ok(Vec::new());
    };
    let Ok(rel) = path_canon.strip_prefix(&workdir_canon) else {
        return Ok(Vec::new());
    };
    // libgit2 addresses tree entries with forward-slash paths, so join the
    // relative components that way regardless of the host separator.
    let rel_str = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    let rel_path = Path::new(&rel_str);

    let head = head_blob_content(&repo, rel_path)?;
    let old = head.as_deref().unwrap_or(&[]);

    // Zero context lines so each hunk's old/new line counts reflect only the
    // changed lines: this is what lets a hunk be classified as a pure add
    // (old_lines == 0), pure delete (new_lines == 0), or a modification.
    let mut opts = git2::DiffOptions::new();
    opts.context_lines(0);
    let patch = Patch::from_buffers(
        old,
        Some(rel_path),
        buffer.as_bytes(),
        Some(rel_path),
        Some(&mut opts),
    )?;
    let mut changes = Vec::with_capacity(patch.num_hunks());
    for index in 0..patch.num_hunks() {
        let (hunk, _lines) = patch.hunk(index)?;
        changes.push(classify_hunk(&hunk));
    }
    Ok(changes)
}

/// Stages the changes UNDER `root` in its repository and commits them with
/// `message`, using the configured git identity. This is a "commit all" for the
/// opened folder: tracked modifications, deletions, and new (non-ignored) files
/// beneath `root` are staged, then committed onto HEAD.
///
/// Staging is scoped to `root`'s subtree (a pathspec relative to the repo work
/// tree), so what is committed matches what the Source Control view shows for
/// that root - a subdirectory root never sweeps in unseen changes elsewhere in
/// the repository.
///
/// # Errors
/// Returns [`GitError::EmptyMessage`] for a blank message,
/// [`GitError::NotARepository`] when `root` is not in a work tree,
/// [`GitError::RepositoryBusy`] during a merge/rebase/etc.,
/// [`GitError::Signature`] when the committer identity is unset,
/// [`GitError::NothingToCommit`] when staging produced no change, or
/// [`GitError::Git`] for any other libgit2 failure.
pub fn commit(root: &Path, message: &str) -> Result<(), GitError> {
    if message.trim().is_empty() {
        return Err(GitError::EmptyMessage);
    }
    let repo = Repository::discover(root).map_err(|_| GitError::NotARepository)?;
    // Refuse to commit mid-operation: a plain single-parent commit here would
    // discard a merge's MERGE_HEAD (and similar), corrupting that state.
    if repo.state() != git2::RepositoryState::Clean {
        return Err(GitError::RepositoryBusy);
    }

    // Stage everything UNDER the root: add_all picks up new and modified
    // (non-ignored) files; update_all restages tracked files including staging
    // their deletions. The pathspec scopes both to the root's subtree.
    let pathspec = root_pathspec(&repo, root)?;
    let mut index = repo.index()?;
    index.add_all([pathspec.as_str()].iter(), git2::IndexAddOption::DEFAULT, None)?;
    index.update_all([pathspec.as_str()].iter(), None)?;
    index.write()?;

    let tree_oid = index.write_tree()?;
    let tree = repo.find_tree(tree_oid)?;
    let signature = repo
        .signature()
        .map_err(|err| GitError::Signature(err.message().to_owned()))?;

    // The parent is the current HEAD commit, or none on an unborn branch (the
    // very first commit in a fresh repository).
    let parent = match repo.head() {
        Ok(head) => Some(head.peel_to_commit()?),
        Err(_) => None,
    };
    // Refuse an empty commit: if the staged tree equals the parent's tree,
    // nothing changed.
    if let Some(parent_commit) = &parent {
        if parent_commit.tree_id() == tree_oid {
            return Err(GitError::NothingToCommit);
        }
    }
    let parents: Vec<&git2::Commit> = parent.iter().collect();
    repo.commit(Some("HEAD"), &signature, &signature, message, &tree, &parents)?;
    Ok(())
}

/// Discovers the repository containing `path`, tolerating a `path` that no
/// longer exists (a deleted file): discovery then starts from its parent
/// directory, which is still on disk.
fn discover_repo(path: &Path) -> Result<Repository, GitError> {
    let start = if path.exists() {
        path
    } else {
        path.parent().unwrap_or(path)
    };
    Repository::discover(start).map_err(|_| GitError::NotARepository)
}

/// The workspace-relative, forward-slash path of `path` within its repository's
/// work tree. Handles a deleted file (whose own path cannot be canonicalized) by
/// resolving through its parent directory.
///
/// # Errors
/// [`GitError::NotARepository`] when there is no work tree, or [`GitError::Git`]
/// when the path cannot be resolved or lies outside the work tree.
fn workdir_relative(repo: &Repository, path: &Path) -> Result<String, GitError> {
    let workdir = repo.workdir().ok_or(GitError::NotARepository)?;
    let workdir_canon = workdir.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let path_canon = if path.exists() {
        path.canonicalize().map_err(|e| GitError::Git(e.to_string()))?
    } else {
        // A deleted file: canonicalize its parent and rejoin the file name.
        let parent = path.parent().ok_or_else(|| GitError::Git("no parent".to_owned()))?;
        let name = path
            .file_name()
            .ok_or_else(|| GitError::Git("no file name".to_owned()))?;
        parent
            .canonicalize()
            .map_err(|e| GitError::Git(e.to_string()))?
            .join(name)
    };
    let rel = path_canon
        .strip_prefix(&workdir_canon)
        .map_err(|_| GitError::Git("path is outside the work tree".to_owned()))?;
    let rel_str = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    if rel_str.is_empty() {
        return Err(GitError::Git("empty repository-relative path".to_owned()));
    }
    Ok(rel_str)
}

/// Stages the file at `path`: adds its current content to the index (a new or
/// modified file) or records its deletion (a file removed from disk).
///
/// # Errors
/// [`GitError::NotARepository`] when `path` is not in a work tree, or
/// [`GitError::Git`] on any libgit2 failure.
pub fn stage(path: &Path) -> Result<(), GitError> {
    let repo = discover_repo(path)?;
    let rel = workdir_relative(&repo, path)?;
    let mut index = repo.index()?;
    if path.exists() {
        index.add_path(Path::new(&rel))?;
    } else {
        index.remove_path(Path::new(&rel))?;
    }
    index.write()?;
    Ok(())
}

/// Unstages the file at `path`: resets its index entry to HEAD, leaving the
/// working-tree change intact. On an unborn branch (no HEAD) it drops the file
/// from the index, undoing a first `add`.
///
/// # Errors
/// [`GitError::NotARepository`] when `path` is not in a work tree, or
/// [`GitError::Git`] on any libgit2 failure.
pub fn unstage(path: &Path) -> Result<(), GitError> {
    let repo = discover_repo(path)?;
    let rel = workdir_relative(&repo, path)?;
    if let Ok(head) = repo.head() {
        let commit = head.peel_to_commit()?;
        repo.reset_default(Some(commit.as_object()), [Path::new(&rel)].iter())?;
    } else {
        // Unborn branch (no HEAD): drop the entry from the index to undo a first
        // `add`.
        let mut index = repo.index()?;
        index.remove_path(Path::new(&rel))?;
        index.write()?;
    }
    Ok(())
}

/// Commits whatever is currently staged in `root`'s repository (the index as-is),
/// without staging anything first - the counterpart to [`commit`], for a
/// staged-only commit.
///
/// # Errors
/// [`GitError::EmptyMessage`] for a blank message, [`GitError::NotARepository`]
/// when `root` is not in a work tree, [`GitError::RepositoryBusy`] mid-operation,
/// [`GitError::Signature`] when the identity is unset, [`GitError::NothingToCommit`]
/// when the index matches HEAD, or [`GitError::Git`] for any other failure.
pub fn commit_index(root: &Path, message: &str) -> Result<(), GitError> {
    if message.trim().is_empty() {
        return Err(GitError::EmptyMessage);
    }
    let repo = Repository::discover(root).map_err(|_| GitError::NotARepository)?;
    if repo.state() != git2::RepositoryState::Clean {
        return Err(GitError::RepositoryBusy);
    }
    let mut index = repo.index()?;
    let tree_oid = index.write_tree()?;
    let tree = repo.find_tree(tree_oid)?;
    let signature = repo
        .signature()
        .map_err(|err| GitError::Signature(err.message().to_owned()))?;
    let parent = match repo.head() {
        Ok(head) => Some(head.peel_to_commit()?),
        Err(_) => None,
    };
    if let Some(parent_commit) = &parent {
        if parent_commit.tree_id() == tree_oid {
            return Err(GitError::NothingToCommit);
        }
    }
    let parents: Vec<&git2::Commit> = parent.iter().collect();
    repo.commit(Some("HEAD"), &signature, &signature, message, &tree, &parents)?;
    Ok(())
}

/// Blames the file at `path`, returning the commit attribution for each run of
/// lines (author, author time, one-line summary, short commit id), for the
/// editor's current-line blame annotation.
///
/// Blames the committed history (as of HEAD); a file not tracked in the
/// repository, or outside one, yields an empty list rather than an error.
/// Line numbers are those of the committed file, so uncommitted edits shift the
/// mapping until saved and committed.
///
/// # Errors
/// Returns [`GitError::NotARepository`] when `path` is not in a work tree, or
/// [`GitError::Git`] if the path cannot be located in the work tree.
pub fn blame(path: &Path) -> Result<Vec<GitBlameHunk>, GitError> {
    let repo = Repository::discover(path).map_err(|_| GitError::NotARepository)?;
    let workdir = repo.workdir().ok_or(GitError::NotARepository)?;
    let workdir_canon = workdir.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let Ok(path_canon) = path.canonicalize() else {
        return Ok(Vec::new());
    };
    let Ok(rel) = path_canon.strip_prefix(&workdir_canon) else {
        return Ok(Vec::new());
    };
    let rel_str = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");

    // A new/untracked file has no committed history to blame; treat as empty.
    let Ok(blame) = repo.blame_file(Path::new(&rel_str), None) else {
        return Ok(Vec::new());
    };

    let mut hunks = Vec::with_capacity(blame.len());
    for index in 0..blame.len() {
        let Some(hunk) = blame.get_index(index) else {
            continue;
        };
        let commit_id = hunk.final_commit_id();
        let (author, time, summary) = match repo.find_commit(commit_id) {
            Ok(commit) => {
                let sig = commit.author();
                (
                    sig.name().unwrap_or("Unknown").to_owned(),
                    sig.when().seconds(),
                    commit.summary().unwrap_or("").to_owned(),
                )
            }
            Err(_) => ("Unknown".to_owned(), 0, String::new()),
        };
        hunks.push(GitBlameHunk {
            start_line: u32::try_from(hunk.final_start_line()).unwrap_or(0),
            line_count: u32::try_from(hunk.lines_in_hunk()).unwrap_or(0),
            author,
            time,
            summary,
            commit: commit_id.to_string().chars().take(8).collect(),
        });
    }
    Ok(hunks)
}

/// Discards the working-tree changes to the file at `path`: an untracked file
/// is moved to the OS trash (recoverable), and a tracked file is reverted to its
/// HEAD contents (its uncommitted edits are dropped - the caller confirms first).
///
/// The file must exist on disk (its path is canonicalized). Restoring a
/// tracked-but-deleted file is not supported here.
///
/// # Errors
/// Returns [`GitError::NotARepository`] when `path` is not in a work tree,
/// [`GitError::Trash`] if trashing an untracked file fails, or [`GitError::Git`]
/// if the path cannot be located in the work tree or the revert fails.
pub fn discard(path: &Path) -> Result<(), GitError> {
    let repo = Repository::discover(path).map_err(|_| GitError::NotARepository)?;
    let workdir = repo.workdir().ok_or(GitError::NotARepository)?;
    let workdir_canon = workdir.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let path_canon = path.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let rel = path_canon
        .strip_prefix(&workdir_canon)
        .map_err(|_| GitError::Git("path is outside the repository".to_owned()))?;
    let rel_str = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    // Defense in depth: an empty pathspec matches the WHOLE tree, so a force
    // checkout-head would wipe every uncommitted change. Discard operates on a
    // single file, so refuse an empty (work-tree-root) path outright.
    if rel_str.is_empty() {
        return Err(GitError::Git(
            "refusing to discard the entire work tree".to_owned(),
        ));
    }

    let status = repo
        .status_file(Path::new(&rel_str))
        .unwrap_or_else(|_| Status::empty());
    if status.is_wt_new() {
        // Untracked: trash it (recoverable) rather than reverting to a HEAD that
        // has no version of it.
        trash::delete(&path_canon).map_err(|err| GitError::Trash(err.to_string()))?;
    } else {
        // Tracked: force the work tree (and index) for this one path back to
        // HEAD, dropping the uncommitted edits.
        let mut checkout = git2::build::CheckoutBuilder::new();
        checkout.force();
        checkout.path(rel_str.as_str());
        repo.checkout_head(Some(&mut checkout))?;
    }
    Ok(())
}

/// The git pathspec that scopes staging to `root`'s subtree within its
/// repository: the root's path relative to the work tree (forward-slash), or
/// `"*"` when the root IS the work-tree top (whole repo) or cannot be located
/// under it.
fn root_pathspec(repo: &Repository, root: &Path) -> Result<String, GitError> {
    let Some(workdir) = repo.workdir() else {
        return Ok("*".to_owned());
    };
    let workdir_canon = workdir.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let root_canon = root.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let Ok(rel) = root_canon.strip_prefix(&workdir_canon) else {
        return Ok("*".to_owned());
    };
    let spec = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    Ok(if spec.is_empty() { "*".to_owned() } else { spec })
}

/// Returns the committed (HEAD) contents of the file at `path`, or `None` when
/// it is not tracked in HEAD (a new or untracked file) or not in a repository.
///
/// Used by the Source Control diff view as the "before" side. The file must
/// exist on disk (its path is canonicalized to locate it within the work tree);
/// a deleted file has no on-disk path and is not diffed this way.
///
/// # Errors
/// Returns [`GitError::NotARepository`] when `path` is not in a work tree, or
/// [`GitError::Git`] if the HEAD blob cannot be read.
pub fn head_file(path: &Path) -> Result<Option<String>, GitError> {
    let repo = Repository::discover(path).map_err(|_| GitError::NotARepository)?;
    let workdir = repo.workdir().ok_or(GitError::NotARepository)?;
    let workdir_canon = workdir.canonicalize().map_err(|e| GitError::Git(e.to_string()))?;
    let Ok(path_canon) = path.canonicalize() else {
        return Ok(None);
    };
    let Ok(rel) = path_canon.strip_prefix(&workdir_canon) else {
        return Ok(None);
    };
    let rel_str = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    match head_blob_content(&repo, Path::new(&rel_str))? {
        Some(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        None => Ok(None),
    }
}

/// Lists the changed files across every repository containing a workspace root,
/// for the Source Control view. Each root's repository is discovered and its
/// working-tree status collected; entries are filtered to files inside that
/// root, de-duplicated across roots that share a repository, and sorted by path.
///
/// A root not inside any repository contributes nothing (it is skipped, not an
/// error), so a mixed workspace of git and non-git folders still works.
///
/// # Errors
/// Returns [`GitError::Git`] if reading a repository's status fails.
pub fn status(roots: &[PathBuf]) -> Result<Vec<GitStatusEntry>, GitError> {
    let mut seen = HashSet::new();
    let mut entries = Vec::new();
    for root in roots {
        let Ok(repo) = Repository::discover(root) else {
            continue;
        };
        let Some(workdir) = repo.workdir() else {
            continue;
        };
        let Ok(workdir_canon) = workdir.canonicalize() else {
            continue;
        };
        let Ok(root_canon) = root.canonicalize() else {
            continue;
        };

        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .include_ignored(false)
            .recurse_untracked_dirs(true)
            // Detect renames so a moved file shows as one "renamed" entry rather
            // than a delete plus an add.
            .renames_head_to_index(true)
            .renames_index_to_workdir(true);
        let statuses = repo.statuses(Some(&mut options))?;

        for entry in statuses.iter() {
            let Some(rel) = entry.path() else {
                continue;
            };
            let abs = workdir_canon.join(rel);
            // Only report files inside the workspace root being scanned.
            if !abs.starts_with(&root_canon) {
                continue;
            }
            let path = abs.to_string_lossy().into_owned();
            let flags = entry.status();
            // A file can be changed both in the index (staged) and in the working
            // tree (unstaged); emit an entry for each side that changed.
            if let Some(status) = classify_index(flags) {
                if seen.insert((path.clone(), true)) {
                    entries.push(GitStatusEntry { path: path.clone(), status, staged: true });
                }
            }
            if let Some(status) = classify_worktree(flags) {
                if seen.insert((path.clone(), false)) {
                    entries.push(GitStatusEntry { path, status, staged: false });
                }
            }
        }
    }
    // Group by staged (staged first), then by path within each group.
    entries.sort_by(|a, b| b.staged.cmp(&a.staged).then_with(|| a.path.cmp(&b.path)));
    Ok(entries)
}

/// The staged change for a file (HEAD vs index), or `None` when the index
/// matches HEAD for it.
fn classify_index(status: Status) -> Option<GitFileStatus> {
    if status.is_index_new() {
        Some(GitFileStatus::Added)
    } else if status.is_index_modified() || status.is_index_typechange() {
        Some(GitFileStatus::Modified)
    } else if status.is_index_deleted() {
        Some(GitFileStatus::Deleted)
    } else if status.is_index_renamed() {
        Some(GitFileStatus::Renamed)
    } else {
        None
    }
}

/// The unstaged change for a file (index vs working tree), or `None` when the
/// working tree matches the index for it. A conflicted file is reported here.
fn classify_worktree(status: Status) -> Option<GitFileStatus> {
    if status.is_conflicted() {
        Some(GitFileStatus::Conflicted)
    } else if status.is_wt_new() {
        Some(GitFileStatus::Untracked)
    } else if status.is_wt_modified() || status.is_wt_typechange() {
        Some(GitFileStatus::Modified)
    } else if status.is_wt_deleted() {
        Some(GitFileStatus::Deleted)
    } else if status.is_wt_renamed() {
        Some(GitFileStatus::Renamed)
    } else {
        None
    }
}

/// The bytes of `rel_path`'s blob in HEAD, or `None` when it is not tracked
/// there (a new file or an unborn branch), in which case the file is all-added.
fn head_blob_content(repo: &Repository, rel_path: &Path) -> Result<Option<Vec<u8>>, GitError> {
    // An unborn branch (no commits yet) has no HEAD to peel; treat as new file.
    let Ok(head) = repo.head() else {
        return Ok(None);
    };
    let tree = head.peel_to_tree()?;
    let Ok(entry) = tree.get_path(rel_path) else {
        return Ok(None);
    };
    let object = entry.to_object(repo)?;
    Ok(object.as_blob().map(|blob| blob.content().to_vec()))
}

/// Classifies one diff hunk into a change run in buffer line numbers.
///
/// A hunk with no old lines is a pure insertion (added); one with no new lines
/// is a pure deletion (a single-line marker at the removal point); anything
/// else is a modification of the new lines it covers.
fn classify_hunk(hunk: &DiffHunk<'_>) -> GitLineChange {
    let old_lines = hunk.old_lines();
    let new_start = hunk.new_start();
    let new_lines = hunk.new_lines();

    if old_lines == 0 {
        GitLineChange {
            kind: GitChangeKind::Added,
            start: new_start,
            end: new_start + new_lines.saturating_sub(1),
        }
    } else if new_lines == 0 {
        let line = new_start.max(1);
        GitLineChange {
            kind: GitChangeKind::Deleted,
            start: line,
            end: line,
        }
    } else {
        GitLineChange {
            kind: GitChangeKind::Modified,
            start: new_start,
            end: new_start + new_lines.saturating_sub(1),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Initializes a git repo at `dir` with one committed `name` = `content`.
    fn init_repo_with_file(dir: &Path, name: &str, content: &str) {
        let repo = Repository::init(dir).expect("init repo");
        std::fs::write(dir.join(name), content).expect("write file");
        let mut index = repo.index().expect("index");
        index.add_path(Path::new(name)).expect("add path");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("write tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = git2::Signature::now("Test", "test@example.com").expect("sig");
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .expect("commit");
    }

    #[test]
    fn unchanged_buffer_has_no_changes() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\ntwo\nthree\n");
        let changes =
            diff_against_head(&dir.path().join("a.txt"), "one\ntwo\nthree\n").expect("diff");
        assert!(changes.is_empty());
    }

    #[test]
    fn an_appended_line_is_added() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\ntwo\n");
        let changes =
            diff_against_head(&dir.path().join("a.txt"), "one\ntwo\nthree\n").expect("diff");
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].kind, GitChangeKind::Added);
        assert_eq!((changes[0].start, changes[0].end), (3, 3));
    }

    #[test]
    fn a_changed_line_is_modified() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\ntwo\nthree\n");
        let changes =
            diff_against_head(&dir.path().join("a.txt"), "one\nTWO\nthree\n").expect("diff");
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].kind, GitChangeKind::Modified);
        assert_eq!((changes[0].start, changes[0].end), (2, 2));
    }

    #[test]
    fn a_removed_line_is_deleted() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\ntwo\nthree\n");
        let changes = diff_against_head(&dir.path().join("a.txt"), "one\nthree\n").expect("diff");
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].kind, GitChangeKind::Deleted);
    }

    #[test]
    fn an_untracked_file_is_all_added() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "tracked.txt", "x\n");
        // A second file that exists but was never committed.
        std::fs::write(dir.path().join("new.txt"), "a\nb\n").expect("write new");
        let changes = diff_against_head(&dir.path().join("new.txt"), "a\nb\n").expect("diff");
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].kind, GitChangeKind::Added);
        assert_eq!((changes[0].start, changes[0].end), (1, 2));
    }

    #[test]
    fn a_file_outside_any_repository_is_not_a_repository() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::fs::write(dir.path().join("loose.txt"), "x\n").expect("write");
        let err = diff_against_head(&dir.path().join("loose.txt"), "y\n")
            .expect_err("no repo should error");
        assert!(matches!(err, GitError::NotARepository));
    }

    #[test]
    fn status_reports_modified_untracked_and_clean() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "tracked.txt", "one\n");
        let roots = vec![dir.path().to_path_buf()];

        // A clean repository has nothing to report.
        assert!(status(&roots).expect("status clean").is_empty());

        // Modify the tracked file and add an untracked one.
        std::fs::write(dir.path().join("tracked.txt"), "one\ntwo\n").expect("modify");
        std::fs::write(dir.path().join("new.txt"), "fresh\n").expect("write new");

        let entries = status(&roots).expect("status");
        let by_name = |suffix: &str| {
            entries
                .iter()
                .find(|e| e.path.ends_with(suffix))
                .map(|e| e.status)
        };
        assert_eq!(by_name("tracked.txt"), Some(GitFileStatus::Modified));
        assert_eq!(by_name("new.txt"), Some(GitFileStatus::Untracked));
        assert_eq!(entries.len(), 2);
    }

    #[test]
    fn stage_then_unstage_moves_a_change_between_index_and_worktree() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\n");
        let roots = vec![dir.path().to_path_buf()];
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "one\ntwo\n").expect("modify");

        // Modified but unstaged.
        let entries = status(&roots).expect("status");
        assert!(entries
            .iter()
            .any(|e| e.path.ends_with("a.txt") && !e.staged && e.status == GitFileStatus::Modified));

        // After staging: a staged entry, and no unstaged one (working tree now
        // matches the index).
        stage(&file).expect("stage");
        let entries = status(&roots).expect("status staged");
        assert!(entries.iter().any(|e| e.path.ends_with("a.txt") && e.staged));
        assert!(!entries.iter().any(|e| e.path.ends_with("a.txt") && !e.staged));

        // Unstaging returns it to the working tree.
        unstage(&file).expect("unstage");
        let entries = status(&roots).expect("status unstaged");
        assert!(entries.iter().any(|e| e.path.ends_with("a.txt") && !e.staged));
        assert!(!entries.iter().any(|e| e.path.ends_with("a.txt") && e.staged));
    }

    #[test]
    fn stage_and_unstage_a_deletion() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\n");
        let roots = vec![dir.path().to_path_buf()];
        let file = dir.path().join("a.txt");
        std::fs::remove_file(&file).expect("delete");

        // The deletion starts unstaged.
        let entries = status(&roots).expect("status");
        assert!(entries
            .iter()
            .any(|e| e.path.ends_with("a.txt") && !e.staged && e.status == GitFileStatus::Deleted));

        // Staging the deletion (the file is gone, so discovery must use the
        // parent dir) records it in the index.
        stage(&file).expect("stage deletion");
        let entries = status(&roots).expect("status staged");
        assert!(entries
            .iter()
            .any(|e| e.path.ends_with("a.txt") && e.staged && e.status == GitFileStatus::Deleted));

        // And it can be unstaged again.
        unstage(&file).expect("unstage deletion");
        let entries = status(&roots).expect("status unstaged");
        assert!(entries
            .iter()
            .any(|e| e.path.ends_with("a.txt") && !e.staged && e.status == GitFileStatus::Deleted));
    }

    #[test]
    fn a_partially_staged_file_appears_in_both_groups() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\n");
        let file = dir.path().join("a.txt");
        // Stage one revision, then edit again without staging.
        std::fs::write(&file, "one\ntwo\n").expect("edit 1");
        stage(&file).expect("stage");
        std::fs::write(&file, "one\ntwo\nthree\n").expect("edit 2");

        let entries = status(&[dir.path().to_path_buf()]).expect("status");
        assert!(entries.iter().any(|e| e.path.ends_with("a.txt") && e.staged));
        assert!(entries.iter().any(|e| e.path.ends_with("a.txt") && !e.staged));
    }

    #[test]
    fn commit_index_commits_only_what_is_staged() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\n");
        set_identity(dir.path());
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "one\ntwo\n").expect("modify a");
        std::fs::write(dir.path().join("b.txt"), "fresh\n").expect("write b");

        // Stage only a.txt, then commit the index.
        stage(&file).expect("stage a");
        commit_index(dir.path(), "commit a").expect("commit index");

        // a.txt is committed (gone from status); b.txt is still untracked.
        let entries = status(&[dir.path().to_path_buf()]).expect("status");
        assert!(!entries.iter().any(|e| e.path.ends_with("a.txt")));
        assert!(entries.iter().any(|e| e.path.ends_with("b.txt") && !e.staged));

        // With nothing staged now, a second index commit is a no-op error.
        assert!(matches!(
            commit_index(dir.path(), "again"),
            Err(GitError::NothingToCommit)
        ));
    }

    #[test]
    fn head_file_returns_committed_contents_and_none_for_untracked() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "committed\n");
        // The working copy diverges, but HEAD still holds the committed text.
        std::fs::write(dir.path().join("a.txt"), "working\n").expect("modify");
        assert_eq!(
            head_file(&dir.path().join("a.txt")).expect("head").as_deref(),
            Some("committed\n"),
        );
        // An untracked file has no HEAD version.
        std::fs::write(dir.path().join("new.txt"), "x\n").expect("write new");
        assert!(head_file(&dir.path().join("new.txt"))
            .expect("head new")
            .is_none());
    }

    /// Sets a committer identity on the repo at `dir` so `repo.signature()`
    /// (and thus `commit`) works without a global git config.
    fn set_identity(dir: &Path) {
        let repo = Repository::open(dir).expect("open repo");
        let mut config = repo.config().expect("config");
        config.set_str("user.name", "Test").expect("set name");
        config.set_str("user.email", "test@example.com").expect("set email");
    }

    #[test]
    fn commit_stages_changes_advances_head_and_refuses_empty_and_no_op() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\n");
        set_identity(dir.path());
        let repo = Repository::open(dir.path()).expect("open");
        let first = repo.head().expect("head").peel_to_commit().expect("commit");

        // A blank message is refused before anything is staged.
        assert!(matches!(
            commit(dir.path(), "   ").expect_err("blank message"),
            GitError::EmptyMessage
        ));

        // Delete a tracked file and add a new one, then commit.
        std::fs::remove_file(dir.path().join("a.txt")).expect("delete");
        std::fs::write(dir.path().join("b.txt"), "new\n").expect("new file");
        commit(dir.path(), "second commit").expect("commit");

        // The working tree is clean afterwards.
        assert!(status(&[dir.path().to_path_buf()])
            .expect("status")
            .is_empty());

        // HEAD advanced: new commit, parent is the first, message matches, and
        // the tree reflects the delete (no a.txt) plus the add (b.txt).
        let head = repo.head().expect("head").peel_to_commit().expect("commit");
        assert_ne!(head.id(), first.id());
        assert_eq!(head.parent(0).expect("parent").id(), first.id());
        assert_eq!(head.message(), Some("second commit"));
        let tree = head.tree().expect("tree");
        assert!(tree.get_path(Path::new("b.txt")).is_ok());
        assert!(tree.get_path(Path::new("a.txt")).is_err());

        // A follow-up commit with no changes is refused.
        assert!(matches!(
            commit(dir.path(), "nothing").expect_err("no changes"),
            GitError::NothingToCommit
        ));
    }

    #[test]
    fn commit_is_scoped_to_the_root_subtree() {
        // A repo with two subdirectories, each with a committed file.
        let dir = tempfile::tempdir().expect("temp dir");
        let repo = Repository::init(dir.path()).expect("init");
        for rel in ["sub_a/x.txt", "sub_b/y.txt"] {
            let path = dir.path().join(rel);
            std::fs::create_dir_all(path.parent().expect("parent")).expect("mkdir");
            std::fs::write(&path, "orig\n").expect("write");
        }
        let mut index = repo.index().expect("index");
        index
            .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
            .expect("add");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = git2::Signature::now("Test", "test@example.com").expect("sig");
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .expect("commit");
        set_identity(dir.path());

        // Modify a file in each subtree, then commit only sub_a.
        std::fs::write(dir.path().join("sub_a/x.txt"), "changed\n").expect("mod a");
        std::fs::write(dir.path().join("sub_b/y.txt"), "changed\n").expect("mod b");
        commit(&dir.path().join("sub_a"), "commit a only").expect("commit");

        // sub_b's change is untouched: it still shows as modified.
        let changes = status(&[dir.path().to_path_buf()]).expect("status");
        assert_eq!(changes.len(), 1);
        assert!(changes[0].path.replace('\\', "/").ends_with("sub_b/y.txt"));
        assert_eq!(changes[0].status, GitFileStatus::Modified);
    }

    #[test]
    fn discard_reverts_a_modified_file_and_trashes_an_untracked_one() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "committed\n");

        // A modified tracked file reverts to its HEAD contents.
        let tracked = dir.path().join("a.txt");
        std::fs::write(&tracked, "local edits\n").expect("modify");
        discard(&tracked).expect("discard tracked");
        assert_eq!(std::fs::read_to_string(&tracked).expect("read"), "committed\n");

        // An untracked file is removed (trashed) from the work tree.
        let untracked = dir.path().join("new.txt");
        std::fs::write(&untracked, "scratch\n").expect("write untracked");
        discard(&untracked).expect("discard untracked");
        assert!(!untracked.exists());

        // The repository is clean afterwards.
        assert!(status(&[dir.path().to_path_buf()])
            .expect("status")
            .is_empty());
    }

    #[test]
    fn blame_attributes_committed_lines() {
        let dir = tempfile::tempdir().expect("temp dir");
        init_repo_with_file(dir.path(), "a.txt", "one\ntwo\n");

        let hunks = blame(&dir.path().join("a.txt")).expect("blame");
        assert!(!hunks.is_empty());
        // The committed lines are attributed to the init commit's author.
        let covers_line_1 = hunks
            .iter()
            .find(|h| h.start_line <= 1 && 1 < h.start_line + h.line_count)
            .expect("hunk for line 1");
        assert_eq!(covers_line_1.author, "Test");
        assert_eq!(covers_line_1.summary, "init");
        assert_eq!(covers_line_1.commit.len(), 8);

        // An untracked file yields no blame rather than an error.
        std::fs::write(dir.path().join("new.txt"), "x\n").expect("write");
        assert!(blame(&dir.path().join("new.txt")).expect("blame new").is_empty());
    }

    #[test]
    fn discard_leaves_other_modified_files_untouched() {
        // A repo with two committed files, both then modified.
        let dir = tempfile::tempdir().expect("temp dir");
        let repo = Repository::init(dir.path()).expect("init");
        for name in ["a.txt", "b.txt"] {
            std::fs::write(dir.path().join(name), "orig\n").expect("write");
        }
        let mut index = repo.index().expect("index");
        index
            .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
            .expect("add");
        index.write().expect("write index");
        let tree_id = index.write_tree().expect("tree");
        let tree = repo.find_tree(tree_id).expect("find tree");
        let sig = git2::Signature::now("Test", "test@example.com").expect("sig");
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .expect("commit");
        std::fs::write(dir.path().join("a.txt"), "edited a\n").expect("mod a");
        std::fs::write(dir.path().join("b.txt"), "edited b\n").expect("mod b");

        // Discarding a.txt reverts ONLY it; b.txt keeps its uncommitted edits.
        discard(&dir.path().join("a.txt")).expect("discard a");
        assert_eq!(
            std::fs::read_to_string(dir.path().join("a.txt")).expect("read a"),
            "orig\n"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("b.txt")).expect("read b"),
            "edited b\n"
        );
    }

    #[test]
    fn status_of_a_root_outside_any_repository_is_empty() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::fs::write(dir.path().join("loose.txt"), "x\n").expect("write");
        assert!(status(&[dir.path().to_path_buf()])
            .expect("status")
            .is_empty());
    }
}
