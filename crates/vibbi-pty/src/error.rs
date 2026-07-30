//! The typed error enum for the PTY host.

/// Errors produced while hosting a pseudo-terminal session.
///
/// Marked `#[non_exhaustive]` so new failure modes can be added in later
/// milestones without a breaking change. The `portable-pty` operations surface
/// their cause as an `anyhow` chain, which is not a `std::error::Error`; those
/// variants render the full chain into their message rather than exposing the
/// dependency's error type across this crate's public API.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// The pseudo-terminal pair could not be opened.
    #[error("open pty: {0}")]
    OpenPty(String),

    /// The shell program could not be spawned into the pty.
    #[error("spawn shell {program}: {message}")]
    Spawn {
        /// The program that failed to launch.
        program: String,
        /// The underlying failure, rendered as a chain.
        message: String,
    },

    /// The pty's writer or reader handle could not be acquired.
    #[error("acquire pty handle: {0}")]
    Handle(String),

    /// Writing input bytes to the pty failed.
    #[error("write to pty")]
    Write(#[source] std::io::Error),

    /// The input writer's lock was poisoned by a panicked holder.
    #[error("pty writer lock poisoned")]
    WriterPoisoned,

    /// Resizing the pty failed.
    #[error("resize pty: {0}")]
    Resize(String),

    /// Terminating the child process failed.
    #[error("terminate pty child")]
    Kill(#[source] std::io::Error),
}
