//! The network layer: the [`Provider`] trait and its Anthropic implementation.
//!
//! This is the only module that performs IO. It hands the request off to the
//! pure [`build_request_body`](crate::build_request_body) builder, opens a
//! streaming request with [`reqwest`], and adapts the response byte stream
//! through the pure [`SseDecoder`](crate::SseDecoder) into a stream of typed
//! [`DeltaEvent`]s. An Anthropic `error` event is surfaced as a terminal
//! [`ChatError::Api`] item on the stream rather than as a text delta.

use std::collections::VecDeque;
use std::fmt;
use std::future::Future;
use std::pin::Pin;

use futures_util::{Stream, StreamExt};

use crate::error::ChatError;
use crate::request::build_request_body;
use crate::sse::SseDecoder;
use crate::types::{ChatMessage, DeltaEvent, RequestOptions};

/// The hardcoded Anthropic API base URL.
pub const ANTHROPIC_BASE_URL: &str = "https://api.anthropic.com";

/// The default model used when a request does not override it.
pub const DEFAULT_MODEL: &str = "claude-opus-4-6";

/// The Messages endpoint appended to the base URL.
const MESSAGES_PATH: &str = "/v1/messages";

/// The Anthropic API version header value the Messages API requires.
const ANTHROPIC_VERSION: &str = "2023-06-01";

/// A stream of decoded delta events, or a terminal error, from one request.
pub type DeltaStream = Pin<Box<dyn Stream<Item = Result<DeltaEvent, ChatError>> + Send>>;

/// A chat backend that streams a completion for a conversation.
///
/// Kept deliberately thin so a second implementation (an OpenAI-compatible
/// gateway) can be added later without disturbing callers.
pub trait Provider {
    /// Streams a completion for `messages` under `options`.
    ///
    /// The returned stream yields text deltas and lifecycle events in arrival
    /// order and completes when the response ends.
    ///
    /// # Errors
    /// The outer future returns [`ChatError::MissingApiKey`] when the client
    /// holds no key, [`ChatError::Http`] if the request cannot be sent, and
    /// [`ChatError::Status`] on a non-success HTTP status. Each stream item is a
    /// [`ChatError::Http`] on a mid-stream transport failure or a
    /// [`ChatError::Api`] when the server emits an `error` event.
    fn stream(
        &self,
        messages: &[ChatMessage],
        options: &RequestOptions,
    ) -> impl Future<Output = Result<DeltaStream, ChatError>> + Send;
}

/// A streaming client for the Anthropic Messages API.
///
/// Construct with [`new`](AnthropicClient::new), passing the API key *in*; the
/// client never reads the environment. The base URL and model default to
/// [`ANTHROPIC_BASE_URL`] and [`DEFAULT_MODEL`] and can be overridden with
/// [`with_base_url`](AnthropicClient::with_base_url) and
/// [`with_model`](AnthropicClient::with_model).
#[derive(Clone)]
pub struct AnthropicClient {
    http: reqwest::Client,
    base_url: String,
    api_key: String,
    model: String,
}

impl fmt::Debug for AnthropicClient {
    /// Formats the client without ever revealing the API key.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AnthropicClient")
            .field("base_url", &self.base_url)
            .field("model", &self.model)
            .field("api_key", &"<redacted>")
            .finish_non_exhaustive()
    }
}

impl AnthropicClient {
    /// Returns a client that authenticates with `api_key`.
    #[must_use]
    pub fn new(api_key: impl Into<String>) -> Self {
        Self {
            http: reqwest::Client::new(),
            base_url: ANTHROPIC_BASE_URL.to_owned(),
            api_key: api_key.into(),
            model: DEFAULT_MODEL.to_owned(),
        }
    }

    /// Overrides the default model for every request from this client.
    #[must_use]
    pub fn with_model(mut self, model: impl Into<String>) -> Self {
        self.model = model.into();
        self
    }

    /// Overrides the base URL, for a gateway or a test server.
    #[must_use]
    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into();
        self
    }

    /// Returns the client's default model.
    #[must_use]
    pub fn model(&self) -> &str {
        &self.model
    }
}

impl Provider for AnthropicClient {
    fn stream(
        &self,
        messages: &[ChatMessage],
        options: &RequestOptions,
    ) -> impl Future<Output = Result<DeltaStream, ChatError>> + Send {
        // Do the borrowing work eagerly, then move only owned data into the
        // future so the returned future (and stream) borrow nothing.
        let model = options
            .model
            .clone()
            .unwrap_or_else(|| self.model.clone());
        let body = build_request_body(&model, messages, options);
        let url = format!("{}{MESSAGES_PATH}", self.base_url);
        let http = self.http.clone();
        let api_key = self.api_key.clone();

        async move {
            if api_key.trim().is_empty() {
                return Err(ChatError::MissingApiKey);
            }

            let response = http
                .post(url)
                .header("x-api-key", api_key)
                .header("anthropic-version", ANTHROPIC_VERSION)
                .json(&body)
                .send()
                .await
                .map_err(ChatError::Http)?;

            let status = response.status();
            if !status.is_success() {
                let message = response.text().await.unwrap_or_default();
                return Err(ChatError::Status {
                    status: status.as_u16(),
                    message,
                });
            }

            let bytes = response.bytes_stream().map(|r| r.map_err(ChatError::Http));
            Ok(delta_stream(bytes))
        }
    }
}

/// The mutable state driving [`delta_stream`]'s decode loop.
struct DecodeState<S> {
    /// The source byte stream, already mapped to `ChatError`.
    body: Pin<Box<S>>,
    /// The pure SSE framer.
    decoder: SseDecoder,
    /// Decoded events awaiting emission, oldest first.
    pending: VecDeque<DeltaEvent>,
    /// Set once the source is exhausted or a transport error was emitted.
    finished: bool,
}

/// Adapts a byte stream into a [`DeltaStream`].
///
/// Buffers partial frames across chunks via [`SseDecoder`], emits one decoded
/// event per stream item, converts an [`DeltaEvent::Error`] into a terminal
/// [`ChatError::Api`], and forwards a mid-stream transport error verbatim.
fn delta_stream<S, B>(body: S) -> DeltaStream
where
    S: Stream<Item = Result<B, ChatError>> + Send + 'static,
    B: AsRef<[u8]> + Send + 'static,
{
    let state = DecodeState {
        body: Box::pin(body),
        decoder: SseDecoder::new(),
        pending: VecDeque::new(),
        finished: false,
    };

    let stream = futures_util::stream::unfold(state, |mut state| async move {
        loop {
            if let Some(event) = state.pending.pop_front() {
                return Some((to_stream_item(event), state));
            }
            if state.finished {
                return None;
            }
            match state.body.next().await {
                Some(Ok(chunk)) => {
                    let text = String::from_utf8_lossy(chunk.as_ref());
                    let events = state.decoder.push(text.as_ref());
                    state.pending.extend(events);
                }
                Some(Err(err)) => {
                    state.finished = true;
                    return Some((Err(err), state));
                }
                None => {
                    state.finished = true;
                    let events = state.decoder.finish();
                    state.pending.extend(events);
                    // Loop once more to drain the flushed events, if any.
                }
            }
        }
    });

    Box::pin(stream)
}

/// Maps a decoded event to a stream item, turning an error event into an `Err`.
fn to_stream_item(event: DeltaEvent) -> Result<DeltaEvent, ChatError> {
    match event {
        DeltaEvent::Error { message } => Err(ChatError::Api { message }),
        other => Ok(other),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_uses_hardcoded_base_url_and_default_model() {
        let client = AnthropicClient::new("secret");
        assert_eq!(client.base_url, ANTHROPIC_BASE_URL);
        assert_eq!(client.model(), DEFAULT_MODEL);
    }

    #[test]
    fn with_model_overrides_the_default() {
        let client = AnthropicClient::new("secret").with_model("claude-sonnet-4-5");
        assert_eq!(client.model(), "claude-sonnet-4-5");
    }

    #[test]
    fn debug_redacts_the_api_key() {
        let rendered = format!("{:?}", AnthropicClient::new("super-secret-key"));
        assert!(!rendered.contains("super-secret-key"), "got {rendered}");
        assert!(rendered.contains("<redacted>"));
    }

    #[tokio::test]
    async fn delta_stream_reassembles_chunks_and_maps_error_to_err() {
        // A start frame split across two chunks, one text delta, then an error.
        let chunks: Vec<Result<Vec<u8>, ChatError>> = vec![
            Ok(b"event: message_start\ndata: {\"type\":\"mess".to_vec()),
            Ok(
                b"age_start\"}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Hi\"}}\n\n"
                    .to_vec(),
            ),
            Ok(b"event: error\ndata: {\"type\":\"error\",\"error\":{\"message\":\"boom\"}}\n\n".to_vec()),
        ];

        let mut stream = delta_stream(futures_util::stream::iter(chunks));
        let mut got = Vec::new();
        while let Some(item) = stream.next().await {
            got.push(item);
        }

        assert_eq!(got.len(), 3);
        assert!(matches!(got[0], Ok(DeltaEvent::MessageStart)));
        assert!(matches!(&got[1], Ok(DeltaEvent::TextDelta { text }) if text == "Hi"));
        assert!(matches!(&got[2], Err(ChatError::Api { message }) if message == "boom"));
    }

    #[tokio::test]
    async fn delta_stream_forwards_a_transport_error() {
        let chunks: Vec<Result<Vec<u8>, ChatError>> = vec![Err(ChatError::Api {
            message: "mid-stream".to_owned(),
        })];
        let mut stream = delta_stream(futures_util::stream::iter(chunks));
        let first = stream.next().await.expect("one item");
        assert!(matches!(first, Err(ChatError::Api { .. })));
        assert!(stream.next().await.is_none());
    }
}
