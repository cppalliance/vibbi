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

    /// An underlying filesystem operation failed.
    #[error("filesystem operation failed")]
    Io(#[source] std::io::Error),

    /// A value failed to serialize or deserialize.
    #[error("serialization failed")]
    Serde(#[source] serde_json::Error),
}
