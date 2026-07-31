//! Errors produced while hosting a language server.

/// A failure starting or wiring a language-server process.
///
/// Marked `#[non_exhaustive]` so new failure modes can be added without a
/// breaking change.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum LspError {
    /// The server process could not be started (e.g. the program is not on
    /// PATH). Carries the underlying spawn error.
    #[error("could not start language server")]
    Spawn(#[source] std::io::Error),

    /// The spawned process did not expose the expected stdin/stdout pipes.
    #[error("language server pipes unavailable")]
    Pipe,
}
