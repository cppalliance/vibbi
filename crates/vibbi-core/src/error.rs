//! The typed error enum shared across the vibbi crates.

/// Errors produced by the vibbi core layer.
///
/// Marked `#[non_exhaustive]` so new failure modes can be added in later
/// milestones without a breaking change.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// A requested path could not be found or is outside a permitted root.
    #[error("path not found: {0}")]
    PathNotFound(String),

    /// A path resolved to a location outside every permitted workspace root.
    ///
    /// This is the filesystem security boundary: any path arriving from the
    /// frontend is canonicalized and confirmed to sit inside a root before it
    /// is read, written, or listed. A path that escapes (via `..`, a symlink,
    /// or an absolute path elsewhere) produces this error and is never touched.
    #[error("path escapes all workspace roots: {0}")]
    PathEscapesRoot(String),

    /// A path was expected to name a directory but did not.
    #[error("not a directory: {0}")]
    NotADirectory(String),

    /// An underlying filesystem operation failed.
    #[error("filesystem operation failed")]
    Io(#[source] std::io::Error),

    /// A value failed to serialize or deserialize.
    #[error("serialization failed")]
    Serde(#[source] serde_json::Error),
}
