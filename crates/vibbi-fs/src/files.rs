//! Recursive file enumeration across the workspace roots for quick-open.
//!
//! Walks every permitted root with the `ignore` crate - the same gitignore
//! semantics the search engine uses, so hidden files and VCS-ignored paths are
//! skipped - and collects the file paths. Directories are not returned; only
//! files, since quick-open navigates to a file. The total is capped so the walk
//! stays bounded no matter how large the workspace is.
//!
//! Because each walk starts at a canonical root, every path visited is a
//! descendant of that root; a defensive containment check drops anything that
//! somehow resolves outside all roots, so results never escape the permitted
//! set.

use std::path::PathBuf;

use ignore::WalkBuilder;

/// The cap applied when a caller supplies no `max_files`.
const DEFAULT_MAX_FILES: usize = 20_000;

/// Lists the files under every path in `roots`, honoring gitignore rules.
///
/// Each root is walked with hidden and ignored files skipped (matching the
/// search engine). Only files are returned, as absolute path strings, each
/// inside a permitted root. The total is capped by `max_files` (or a default),
/// stopping the walk once the cap is reached.
#[must_use]
pub fn list_files(roots: &[PathBuf], max_files: Option<usize>) -> Vec<String> {
    let cap = max_files.unwrap_or(DEFAULT_MAX_FILES);
    let mut files = Vec::new();
    if cap == 0 || roots.is_empty() {
        return files;
    }

    for root in roots {
        if files.len() >= cap {
            break;
        }
        let walk = WalkBuilder::new(root)
            // Honor `.gitignore` (and `.ignore`) even when the root is not
            // itself a git repository, matching the search engine's behavior.
            .require_git(false)
            .build();
        for entry in walk {
            if files.len() >= cap {
                break;
            }
            let Ok(entry) = entry else { continue };
            if !entry.file_type().is_some_and(|kind| kind.is_file()) {
                continue;
            }
            let path = entry.path();
            // Defensive: the walk only yields descendants of `root`, but never
            // return a path that does not sit inside a permitted root.
            if !roots.iter().any(|permitted| path.starts_with(permitted)) {
                continue;
            }
            files.push(path.to_string_lossy().into_owned());
        }
    }

    files
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    /// Writes `contents` to `dir/name`, creating parents as needed.
    fn write(dir: &Path, name: &str, contents: &str) {
        let path = dir.join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("create parents");
        }
        std::fs::write(path, contents).expect("write file");
    }

    #[test]
    fn lists_files_under_a_root() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), "a.txt", "a");
        write(dir.path(), "nested/b.rs", "b");
        let roots = vec![dir.path().to_path_buf()];

        let files = list_files(&roots, None);

        assert_eq!(files.len(), 2);
        assert!(files.iter().any(|p| p.ends_with("a.txt")));
        assert!(files.iter().any(|p| p.replace('\\', "/").ends_with("nested/b.rs")));
    }

    #[test]
    fn skips_directories() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::fs::create_dir(dir.path().join("empty_dir")).expect("mkdir");
        write(dir.path(), "only.txt", "x");
        let roots = vec![dir.path().to_path_buf()];

        let files = list_files(&roots, None);

        assert_eq!(files.len(), 1);
        assert!(files[0].ends_with("only.txt"));
    }

    #[test]
    fn respects_gitignore() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), ".gitignore", "secret.txt\n");
        write(dir.path(), "secret.txt", "hidden");
        write(dir.path(), "visible.txt", "shown");
        let roots = vec![dir.path().to_path_buf()];

        let files = list_files(&roots, None);

        // `visible.txt` is listed; `secret.txt` is skipped by the `.gitignore`
        // rule (the hidden `.gitignore` dotfile is itself skipped by the walk).
        assert!(files.iter().any(|p| p.ends_with("visible.txt")));
        assert!(!files.iter().any(|p| p.ends_with("secret.txt")));
    }

    #[test]
    fn cap_bounds_the_result() {
        let dir = tempfile::tempdir().expect("temp dir");
        for i in 0..5 {
            write(dir.path(), &format!("f{i}.txt"), "x");
        }
        let roots = vec![dir.path().to_path_buf()];

        let files = list_files(&roots, Some(2));
        assert_eq!(files.len(), 2);

        let zero = list_files(&roots, Some(0));
        assert!(zero.is_empty());
    }

    #[test]
    fn no_roots_yields_no_files() {
        assert!(list_files(&[], None).is_empty());
    }

    #[test]
    fn results_never_escape_the_roots() {
        let base = tempfile::tempdir().expect("temp dir");
        let root = base.path().join("root");
        std::fs::create_dir(&root).expect("mkdir root");
        write(&root, "inside.txt", "in");
        write(base.path(), "outside.txt", "out");
        let roots = vec![root.canonicalize().expect("canon root")];

        let files = list_files(&roots, None);

        assert_eq!(files.len(), 1);
        assert!(files[0].ends_with("inside.txt"));
        for file in &files {
            assert!(roots.iter().any(|r| Path::new(file).starts_with(r)));
        }
    }
}
