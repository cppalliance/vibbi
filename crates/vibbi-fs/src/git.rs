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
    /// How the file changed relative to HEAD.
    pub status: GitFileStatus,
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
            let Some(status) = classify_status(entry.status()) else {
                continue;
            };
            let path = abs.to_string_lossy().into_owned();
            if seen.insert(path.clone()) {
                entries.push(GitStatusEntry { path, status });
            }
        }
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

/// Collapses git2's status bitflags into the single most significant change for
/// the changed-files list, or `None` for an unchanged/ignored entry.
fn classify_status(status: Status) -> Option<GitFileStatus> {
    if status.is_conflicted() {
        Some(GitFileStatus::Conflicted)
    } else if status.is_wt_new() {
        Some(GitFileStatus::Untracked)
    } else if status.is_index_new() {
        Some(GitFileStatus::Added)
    } else if status.is_wt_deleted() || status.is_index_deleted() {
        Some(GitFileStatus::Deleted)
    } else if status.is_wt_renamed() || status.is_index_renamed() {
        Some(GitFileStatus::Renamed)
    } else if status.is_wt_modified()
        || status.is_index_modified()
        || status.is_wt_typechange()
        || status.is_index_typechange()
    {
        Some(GitFileStatus::Modified)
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

    #[test]
    fn status_of_a_root_outside_any_repository_is_empty() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::fs::write(dir.path().join("loose.txt"), "x\n").expect("write");
        assert!(status(&[dir.path().to_path_buf()])
            .expect("status")
            .is_empty());
    }
}
