//! The typed error enum for the chat client.

/// A failure talking to the Anthropic Messages API.
///
/// Marked `#[non_exhaustive]` so later milestones (a second provider, richer
/// stream diagnostics) can add variants without a breaking change.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum ChatError {
    /// The API key handed to the client was missing or blank.
    ///
    /// The key is resolved in the application binary; this variant lets the
    /// binary surface an empty key as one clear error rather than a confusing
    /// authentication failure from the server.
    #[error("missing or blank API key")]
    MissingApiKey,

    /// The HTTP request could not be sent, or the response body failed mid-read.
    #[error("chat request transport failed")]
    #[non_exhaustive]
    Http(#[source] reqwest::Error),

    /// The server answered with a non-success HTTP status.
    ///
    /// `message` carries the raw response body for diagnostics; it is never an
    /// echo of the request and does not contain the API key.
    #[error("anthropic API returned status {status}")]
    #[non_exhaustive]
    Status {
        /// The HTTP status code.
        status: u16,
        /// The response body, for diagnostics.
        message: String,
    },

    /// The stream carried an Anthropic `error` event.
    #[error("anthropic stream error: {message}")]
    #[non_exhaustive]
    Api {
        /// The error message reported in the stream.
        message: String,
    },
}
