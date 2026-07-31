//! The multi-root workspace model and the filesystem operations scoped to it.
//!
//! A [`Workspace`] is a set of permitted root directories. Every path that
//! arrives for a read, write, or directory listing is canonicalized and
//! confirmed to resolve inside one of those roots before the operation runs;
//! a path that escapes every root (through `..`, a symlink, or an absolute
//! path elsewhere) is rejected with [`Error::PathEscapesRoot`] and never
//! touched. This canonicalize-then-contain check is the security boundary the
//! whole filesystem surface is built on.
//!
//! The model is pure and synchronous so it can be unit tested against temp
//! directories with no Tauri, no async runtime, and no watcher. The Tauri
//! command layer owns a `Workspace` behind a lock and maps its typed errors to
//! strings at the IPC boundary.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use vibbi_core::Error;

/// The config-directory file that persists the set of open roots as JSON.
const ROOTS_FILE_NAME: &str = "workspace-roots.json";

/// One permitted workspace root, as reported across the IPC boundary.
///
/// `path` is the canonical absolute path (the stable handle the frontend hands
/// back for listings and reads); `name` is the final path component, for
/// display in the tree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct WorkspaceRoot {
    /// The final path component of the root, for display.
    pub name: String,
    /// The canonical absolute path of the root.
    pub path: String,
}

/// One entry in a directory listing, as reported across the IPC boundary.
///
/// `path` is the absolute path of the entry (a handle the frontend passes back
/// to open or expand it); `name` is its final component; `is_dir` selects a
/// folder from a file so the tree can render and lazily expand it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct DirEntry {
    /// The final path component of the entry.
    pub name: String,
    /// Whether the entry is a directory.
    pub is_dir: bool,
    /// The absolute path of the entry.
    pub path: String,
}

/// A set of permitted root directories and the filesystem operations scoped to
/// them.
///
/// Roots are stored canonicalized and de-duplicated. Construct with
/// [`Workspace::new`], populate with [`Workspace::add_root`], and drive the
/// scoped operations ([`Workspace::list_dir`], [`Workspace::read_file`],
/// [`Workspace::write_file`]) with paths that every method validates first.
#[derive(Debug, Default, Clone)]
pub struct Workspace {
    roots: Vec<PathBuf>,
}

impl Workspace {
    /// Returns an empty workspace with no roots.
    #[must_use]
    pub fn new() -> Self {
        Self { roots: Vec::new() }
    }

    /// Adds `path` as a workspace root, returning its [`WorkspaceRoot`] view.
    ///
    /// The path is canonicalized (resolving `..`, symlinks, and relative
    /// segments) so later containment checks compare like against like. A root
    /// already present is not added twice; its existing view is returned.
    ///
    /// # Errors
    /// Returns [`Error::PathNotFound`] if `path` does not exist,
    /// [`Error::NotADirectory`] if it is not a directory, or [`Error::Io`] for
    /// any other failure while canonicalizing it.
    pub fn add_root(&mut self, path: &Path) -> Result<WorkspaceRoot, Error> {
        let canonical = canonicalize_existing(path)?;
        if !canonical.is_dir() {
            return Err(Error::NotADirectory(canonical.display().to_string()));
        }
        if !self.roots.iter().any(|root| root == &canonical) {
            self.roots.push(canonical.clone());
        }
        Ok(root_view(&canonical))
    }

    /// Removes the root whose canonical path matches `path`, if present.
    ///
    /// Returns whether a root was removed. `path` is canonicalized before the
    /// comparison so a non-canonical spelling of an existing root still matches.
    /// A path that cannot be canonicalized matches nothing and returns `false`.
    #[must_use]
    pub fn remove_root(&mut self, path: &Path) -> bool {
        let Ok(canonical) = path.canonicalize() else {
            return false;
        };
        let before = self.roots.len();
        self.roots.retain(|root| root != &canonical);
        self.roots.len() != before
    }

    /// Returns the current set of roots as their [`WorkspaceRoot`] views.
    #[must_use]
    pub fn roots(&self) -> Vec<WorkspaceRoot> {
        self.roots.iter().map(|root| root_view(root)).collect()
    }

    /// Returns the canonical root paths, for persistence.
    #[must_use]
    pub fn root_paths(&self) -> Vec<PathBuf> {
        self.roots.clone()
    }

    /// Lists the immediate entries of the directory at `path`.
    ///
    /// `path` is validated to sit inside a permitted root before it is read.
    /// Directories sort before files, then each group by name, so the tree has
    /// a stable order.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every
    /// root, [`Error::NotADirectory`] if it is not a directory, or
    /// [`Error::Io`] if the directory cannot be read.
    pub fn list_dir(&self, path: &Path) -> Result<Vec<DirEntry>, Error> {
        let dir = self.resolve_within_roots(path)?;
        if !dir.is_dir() {
            return Err(Error::NotADirectory(dir.display().to_string()));
        }
        let mut entries = Vec::new();
        for entry in std::fs::read_dir(&dir).map_err(Error::Io)? {
            let entry = entry.map_err(Error::Io)?;
            let is_dir = entry.file_type().map_err(Error::Io)?.is_dir();
            entries.push(DirEntry {
                name: entry.file_name().to_string_lossy().into_owned(),
                is_dir,
                path: entry.path().to_string_lossy().into_owned(),
            });
        }
        entries.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(entries)
    }

    /// Reads the file at `path` to a string.
    ///
    /// `path` is validated to sit inside a permitted root before it is read.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every
    /// root, or [`Error::Io`] if the file cannot be read (including when its
    /// bytes are not valid UTF-8).
    pub fn read_file(&self, path: &Path) -> Result<String, Error> {
        let file = self.resolve_within_roots(path)?;
        std::fs::read_to_string(&file).map_err(Error::Io)
    }

    /// Reads the file at `path` as raw bytes.
    ///
    /// `path` is validated to sit inside a permitted root before it is read.
    /// Used for binary content (e.g. an image referenced by a Markdown preview)
    /// that `read_file` would reject as non-UTF-8.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every
    /// root, or [`Error::Io`] if the file cannot be read.
    pub fn read_file_bytes(&self, path: &Path) -> Result<Vec<u8>, Error> {
        let file = self.resolve_within_roots(path)?;
        std::fs::read(&file).map_err(Error::Io)
    }

    /// Writes `contents` to the file at `path`, creating or truncating it.
    ///
    /// `path` is validated to sit inside a permitted root before it is written;
    /// the file itself need not exist yet, but its parent directory must, and
    /// that parent must sit inside a root. This lets a new file be created
    /// inside a root while still rejecting a write that would escape one.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every
    /// root, [`Error::PathNotFound`] if its parent directory does not exist, or
    /// [`Error::Io`] if the write fails.
    pub fn write_file(&self, path: &Path, contents: &str) -> Result<(), Error> {
        let file = self.resolve_within_roots(path)?;
        std::fs::write(&file, contents).map_err(Error::Io)
    }

    /// Creates an empty file at `path`, failing if it already exists.
    ///
    /// `path` is validated to sit inside a permitted root (its parent must
    /// exist and be contained). Uses create-new semantics, so an existing file
    /// is never truncated - it is reported as [`Error::AlreadyExists`].
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every root,
    /// [`Error::AlreadyExists`] if the file already exists, or [`Error::Io`] if
    /// the file cannot be created.
    pub fn create_file(&self, path: &Path) -> Result<(), Error> {
        let file = self.resolve_within_roots(path)?;
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&file)
        {
            Ok(_) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                Err(Error::AlreadyExists(file.display().to_string()))
            }
            Err(err) => Err(Error::Io(err)),
        }
    }

    /// Creates a directory at `path`, failing if it already exists.
    ///
    /// `path` is validated to sit inside a permitted root (its parent must
    /// exist and be contained). Creates a single level (not the whole chain),
    /// matching a tree's "New Folder" on an expanded directory.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every root,
    /// [`Error::AlreadyExists`] if the directory already exists, or
    /// [`Error::Io`] if it cannot be created.
    pub fn create_dir(&self, path: &Path) -> Result<(), Error> {
        let dir = self.resolve_within_roots(path)?;
        match std::fs::create_dir(&dir) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                Err(Error::AlreadyExists(dir.display().to_string()))
            }
            Err(err) => Err(Error::Io(err)),
        }
    }

    /// Renames `from` to `to`; both must resolve inside a permitted root.
    ///
    /// `from` must exist; `to` must not (a rename never overwrites an existing
    /// entry - that is reported as [`Error::AlreadyExists`]). This covers both
    /// a rename in place and a move within the workspace.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if either path resolves outside every
    /// root, [`Error::AlreadyExists`] if `to` already exists, or [`Error::Io`]
    /// if the rename fails.
    pub fn rename(&self, from: &Path, to: &Path) -> Result<(), Error> {
        let src = self.resolve_within_roots(from)?;
        let dst = self.resolve_within_roots(to)?;
        if dst.exists() {
            return Err(Error::AlreadyExists(dst.display().to_string()));
        }
        std::fs::rename(&src, &dst).map_err(Error::Io)
    }

    /// Moves the file or directory at `path` to the OS trash / recycle bin.
    ///
    /// `path` is validated to sit inside a permitted root before it is removed.
    /// The entry goes to the trash rather than being unlinked, so a delete from
    /// the tree is recoverable.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every root,
    /// or [`Error::Trash`] if the trash operation fails.
    pub fn delete_to_trash(&self, path: &Path) -> Result<(), Error> {
        let target = self.resolve_within_roots(path)?;
        trash::delete(&target).map_err(|err| Error::Trash(err.to_string()))
    }

    /// Validates `path` against the permitted roots, returning its resolved
    /// canonical location or a typed error.
    ///
    /// The public entry point to the containment check for callers (e.g. the
    /// git-diff command) that need a validated path to hand to another
    /// subsystem without performing a read, write, or listing themselves.
    ///
    /// # Errors
    /// Returns [`Error::PathEscapesRoot`] if `path` resolves outside every
    /// root, or [`Error::PathNotFound`]/[`Error::Io`] if it cannot be resolved.
    pub fn resolve(&self, path: &Path) -> Result<PathBuf, Error> {
        self.resolve_within_roots(path)
    }

    /// Resolves `path` to a canonical location confirmed inside a permitted
    /// root, or fails with a typed error.
    ///
    /// An existing path is canonicalized directly. A path that does not yet
    /// exist (a new file to write) is resolved through its parent: the parent
    /// is canonicalized and the final component rejoined, so `..` in either
    /// half is collapsed before the containment check. Containment holds when
    /// the resolved path equals a root or is a descendant of one.
    fn resolve_within_roots(&self, path: &Path) -> Result<PathBuf, Error> {
        let resolved = match path.canonicalize() {
            Ok(canonical) => canonical,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => resolve_via_parent(path)?,
            Err(err) => return Err(Error::Io(err)),
        };
        if self.roots.iter().any(|root| resolved.starts_with(root)) {
            Ok(resolved)
        } else {
            Err(Error::PathEscapesRoot(path.display().to_string()))
        }
    }
}

/// Persists the workspace's roots to `config_dir` as a JSON array of paths.
///
/// `config_dir` is created if it does not exist. The stored paths are the
/// canonical roots, so a reload restores the same permitted set.
///
/// # Errors
/// Returns [`Error::Serde`] if the roots cannot be serialized, or [`Error::Io`]
/// if the config directory or file cannot be written.
pub fn save_roots(config_dir: &Path, workspace: &Workspace) -> Result<(), Error> {
    let paths: Vec<String> = workspace
        .root_paths()
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    let json = serde_json::to_string_pretty(&paths).map_err(Error::Serde)?;
    std::fs::create_dir_all(config_dir).map_err(Error::Io)?;
    std::fs::write(config_dir.join(ROOTS_FILE_NAME), json).map_err(Error::Io)?;
    Ok(())
}

/// Loads the persisted root paths from `config_dir`.
///
/// Returns an empty vector when no roots file exists yet, so a first run is not
/// an error. The returned paths are re-validated by [`Workspace::add_root`],
/// which silently drops any root that no longer exists.
///
/// # Errors
/// Returns [`Error::Io`] if the roots file exists but cannot be read, or
/// [`Error::Serde`] if its contents are not valid JSON.
pub fn load_roots(config_dir: &Path) -> Result<Vec<PathBuf>, Error> {
    let raw = match std::fs::read_to_string(config_dir.join(ROOTS_FILE_NAME)) {
        Ok(contents) => contents,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(Error::Io(err)),
    };
    let paths: Vec<String> = serde_json::from_str(&raw).map_err(Error::Serde)?;
    Ok(paths.into_iter().map(PathBuf::from).collect())
}

/// Canonicalizes an existing `path`, mapping a missing path to a typed error.
fn canonicalize_existing(path: &Path) -> Result<PathBuf, Error> {
    match path.canonicalize() {
        Ok(canonical) => Ok(canonical),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            Err(Error::PathNotFound(path.display().to_string()))
        }
        Err(err) => Err(Error::Io(err)),
    }
}

/// Resolves a not-yet-existing `path` through its parent directory.
///
/// The parent must exist and is canonicalized; the final component is then
/// rejoined so the result is a fully resolved path suitable for containment.
fn resolve_via_parent(path: &Path) -> Result<PathBuf, Error> {
    let parent = path
        .parent()
        .ok_or_else(|| Error::PathEscapesRoot(path.display().to_string()))?;
    let file_name = path
        .file_name()
        .ok_or_else(|| Error::PathEscapesRoot(path.display().to_string()))?;
    let parent_canonical = canonicalize_existing(parent)?;
    Ok(parent_canonical.join(file_name))
}

/// Builds a [`WorkspaceRoot`] view from a canonical root path.
fn root_view(canonical: &Path) -> WorkspaceRoot {
    let name = canonical.file_name().map_or_else(
        || canonical.to_string_lossy().into_owned(),
        |n| n.to_string_lossy().into_owned(),
    );
    WorkspaceRoot {
        name,
        path: canonical.to_string_lossy().into_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Creates a workspace rooted at `dir` and returns both.
    fn workspace_at(dir: &Path) -> Workspace {
        let mut ws = Workspace::new();
        ws.add_root(dir).expect("temp dir is a valid root");
        ws
    }

    #[test]
    fn read_write_round_trips() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let file = dir.path().join("note.txt");

        ws.write_file(&file, "hello vibbi").expect("write succeeds");
        let read = ws.read_file(&file).expect("read succeeds");

        assert_eq!(read, "hello vibbi");
    }

    #[test]
    fn write_overwrites_existing_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let file = dir.path().join("note.txt");

        ws.write_file(&file, "first").expect("first write");
        ws.write_file(&file, "second").expect("second write");

        assert_eq!(ws.read_file(&file).expect("read"), "second");
    }

    #[test]
    fn list_dir_returns_expected_entries_sorted() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        std::fs::create_dir(dir.path().join("src")).expect("mkdir src");
        std::fs::write(dir.path().join("Cargo.toml"), "[package]").expect("write file");
        std::fs::write(dir.path().join("readme.md"), "# hi").expect("write file");

        let entries = ws.list_dir(dir.path()).expect("list succeeds");

        // Directory first, then files alphabetically (case-insensitive).
        let names: Vec<&str> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["src", "Cargo.toml", "readme.md"]);
        assert!(entries[0].is_dir);
        assert!(!entries[1].is_dir);
    }

    #[test]
    fn multi_root_add_list_remove() {
        let a = tempfile::tempdir().expect("temp dir a");
        let b = tempfile::tempdir().expect("temp dir b");
        let mut ws = Workspace::new();

        ws.add_root(a.path()).expect("add a");
        ws.add_root(b.path()).expect("add b");
        assert_eq!(ws.roots().len(), 2);

        // Adding the same root twice does not duplicate it.
        ws.add_root(a.path()).expect("re-add a");
        assert_eq!(ws.roots().len(), 2);

        assert!(ws.remove_root(a.path()));
        assert_eq!(ws.roots().len(), 1);
        assert_eq!(
            ws.roots()[0].path,
            b.path().canonicalize().expect("canon b").to_string_lossy()
        );

        // Removing a root that is not present reports no change.
        assert!(!ws.remove_root(a.path()));
    }

    #[test]
    fn add_root_rejects_a_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = dir.path().join("f.txt");
        std::fs::write(&file, "x").expect("write file");
        let mut ws = Workspace::new();

        let err = ws.add_root(&file).expect_err("a file is not a valid root");
        assert!(matches!(err, Error::NotADirectory(_)));
    }

    #[test]
    fn add_root_rejects_a_missing_path() {
        let dir = tempfile::tempdir().expect("temp dir");
        let missing = dir.path().join("does-not-exist");
        let mut ws = Workspace::new();

        let err = ws.add_root(&missing).expect_err("missing path is rejected");
        assert!(matches!(err, Error::PathNotFound(_)));
    }

    #[test]
    fn path_inside_a_root_is_accepted() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let nested = dir.path().join("sub");
        std::fs::create_dir(&nested).expect("mkdir sub");
        std::fs::write(nested.join("inner.txt"), "inside").expect("write");

        // A read of a nested, existing file inside the root succeeds.
        assert_eq!(
            ws.read_file(&nested.join("inner.txt"))
                .expect("read inside"),
            "inside"
        );
        // Listing a nested directory inside the root succeeds.
        assert_eq!(ws.list_dir(&nested).expect("list inside").len(), 1);
    }

    #[test]
    fn dotdot_traversal_out_of_a_root_is_rejected() {
        // A root that is a *subdirectory* of the temp dir, so `..` escapes it.
        let base = tempfile::tempdir().expect("temp dir");
        let root = base.path().join("root");
        std::fs::create_dir(&root).expect("mkdir root");
        // A secret file living outside the root, one level up.
        std::fs::write(base.path().join("secret.txt"), "top secret").expect("write secret");
        let ws = workspace_at(&root);

        // `<root>/../secret.txt` canonicalizes to `<base>/secret.txt`, outside
        // the root, and must be rejected rather than read.
        let escaping = root.join("..").join("secret.txt");
        let err = ws
            .read_file(&escaping)
            .expect_err("a `..` traversal out of the root must be rejected");
        assert!(matches!(err, Error::PathEscapesRoot(_)));
    }

    #[test]
    fn absolute_path_outside_all_roots_is_rejected() {
        let root_dir = tempfile::tempdir().expect("root temp dir");
        let other_dir = tempfile::tempdir().expect("other temp dir");
        let outside = other_dir.path().join("outside.txt");
        std::fs::write(&outside, "elsewhere").expect("write outside");
        let ws = workspace_at(root_dir.path());

        let err = ws
            .read_file(&outside)
            .expect_err("an absolute path in another directory must be rejected");
        assert!(matches!(err, Error::PathEscapesRoot(_)));

        // The same rejection applies to a listing and to a write.
        assert!(matches!(
            ws.list_dir(other_dir.path()).expect_err("list outside"),
            Error::PathEscapesRoot(_)
        ));
        assert!(matches!(
            ws.write_file(&outside, "x").expect_err("write outside"),
            Error::PathEscapesRoot(_)
        ));
    }

    #[test]
    fn read_file_bytes_reads_inside_a_root_and_rejects_outside() {
        let root_dir = tempfile::tempdir().expect("root temp dir");
        let inside = root_dir.path().join("image.bin");
        std::fs::write(&inside, [0u8, 1, 2, 255]).expect("write inside");
        let other_dir = tempfile::tempdir().expect("other temp dir");
        let outside = other_dir.path().join("secret.bin");
        std::fs::write(&outside, [9u8]).expect("write outside");
        let ws = workspace_at(root_dir.path());

        assert_eq!(
            ws.read_file_bytes(&inside).expect("read inside root"),
            vec![0u8, 1, 2, 255]
        );
        assert!(matches!(
            ws.read_file_bytes(&outside)
                .expect_err("a path outside every root must be rejected"),
            Error::PathEscapesRoot(_)
        ));
    }

    #[test]
    fn write_to_new_file_in_root_is_accepted_but_escaping_parent_is_rejected() {
        let base = tempfile::tempdir().expect("temp dir");
        let root = base.path().join("root");
        std::fs::create_dir(&root).expect("mkdir root");
        let ws = workspace_at(&root);

        // A brand-new file inside the root: parent exists and is contained.
        let new_file = root.join("created.txt");
        ws.write_file(&new_file, "new")
            .expect("write new file inside root");
        assert_eq!(ws.read_file(&new_file).expect("read back"), "new");

        // A brand-new file whose resolved parent is outside the root is rejected.
        let escaping = root.join("..").join("escaped.txt");
        let err = ws
            .write_file(&escaping, "no")
            .expect_err("write escaping the root must be rejected");
        assert!(matches!(err, Error::PathEscapesRoot(_)));
    }

    #[test]
    fn roots_persist_and_reload() {
        let config = tempfile::tempdir().expect("config dir");
        let a = tempfile::tempdir().expect("root a");
        let b = tempfile::tempdir().expect("root b");
        let mut ws = Workspace::new();
        ws.add_root(a.path()).expect("add a");
        ws.add_root(b.path()).expect("add b");

        save_roots(config.path(), &ws).expect("save roots");
        let loaded = load_roots(config.path()).expect("load roots");

        assert_eq!(loaded.len(), 2);
        // Rebuilding a workspace from the loaded paths yields the same roots.
        let mut restored = Workspace::new();
        for path in &loaded {
            restored.add_root(path).expect("re-add loaded root");
        }
        assert_eq!(restored.roots().len(), 2);
    }

    #[test]
    fn load_roots_returns_empty_when_absent() {
        let config = tempfile::tempdir().expect("config dir");
        assert!(load_roots(config.path()).expect("load absent").is_empty());
    }

    #[test]
    fn create_file_makes_an_empty_file_and_refuses_to_clobber() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let file = dir.path().join("new.txt");

        ws.create_file(&file).expect("create new file");
        assert_eq!(ws.read_file(&file).expect("read back"), "");

        // A second create does not truncate the file; it is refused.
        ws.write_file(&file, "keep me").expect("write");
        let err = ws.create_file(&file).expect_err("create over existing");
        assert!(matches!(err, Error::AlreadyExists(_)));
        assert_eq!(ws.read_file(&file).expect("still there"), "keep me");
    }

    #[test]
    fn create_dir_makes_a_directory_and_refuses_to_clobber() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let sub = dir.path().join("sub");

        ws.create_dir(&sub).expect("create dir");
        assert!(sub.is_dir());

        let err = ws.create_dir(&sub).expect_err("create over existing");
        assert!(matches!(err, Error::AlreadyExists(_)));
    }

    #[test]
    fn create_file_escaping_the_root_is_rejected() {
        let base = tempfile::tempdir().expect("temp dir");
        let root = base.path().join("root");
        std::fs::create_dir(&root).expect("mkdir root");
        let ws = workspace_at(&root);

        let escaping = root.join("..").join("escaped.txt");
        let err = ws.create_file(&escaping).expect_err("escaping create rejected");
        assert!(matches!(err, Error::PathEscapesRoot(_)));
    }

    #[test]
    fn rename_moves_a_file_and_refuses_to_overwrite() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let from = dir.path().join("a.txt");
        let to = dir.path().join("b.txt");
        ws.write_file(&from, "content").expect("write");

        ws.rename(&from, &to).expect("rename");
        assert!(!from.exists());
        assert_eq!(ws.read_file(&to).expect("read renamed"), "content");

        // Renaming onto an existing path is refused rather than clobbering it.
        let other = dir.path().join("c.txt");
        ws.write_file(&other, "other").expect("write other");
        let err = ws.rename(&other, &to).expect_err("rename onto existing");
        assert!(matches!(err, Error::AlreadyExists(_)));
        assert_eq!(ws.read_file(&other).expect("other untouched"), "other");
    }

    #[test]
    fn rename_escaping_the_root_is_rejected() {
        let base = tempfile::tempdir().expect("temp dir");
        let root = base.path().join("root");
        std::fs::create_dir(&root).expect("mkdir root");
        let ws = workspace_at(&root);
        let from = root.join("a.txt");
        ws.write_file(&from, "x").expect("write");

        let escaping = root.join("..").join("escaped.txt");
        let err = ws.rename(&from, &escaping).expect_err("escaping rename rejected");
        assert!(matches!(err, Error::PathEscapesRoot(_)));
        // The source is untouched by a rejected rename.
        assert!(from.exists());
    }

    #[test]
    fn delete_to_trash_removes_a_file_from_the_root() {
        let dir = tempfile::tempdir().expect("temp dir");
        let ws = workspace_at(dir.path());
        let file = dir.path().join("trash-me.txt");
        ws.write_file(&file, "bye").expect("write");

        ws.delete_to_trash(&file).expect("trash");
        assert!(!file.exists());
    }

    #[test]
    fn delete_to_trash_escaping_the_root_is_rejected() {
        let root_dir = tempfile::tempdir().expect("root");
        let other_dir = tempfile::tempdir().expect("other");
        let outside = other_dir.path().join("outside.txt");
        std::fs::write(&outside, "safe").expect("write outside");
        let ws = workspace_at(root_dir.path());

        let err = ws.delete_to_trash(&outside).expect_err("escaping trash rejected");
        assert!(matches!(err, Error::PathEscapesRoot(_)));
        // The outside file is never touched.
        assert!(outside.exists());
    }
}
