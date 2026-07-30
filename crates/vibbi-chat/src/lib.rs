//! Anthropic Messages API streaming client for vibbi.
//!
//! This crate is the network-thin half of the chat panel: it builds the request
//! body for the [Anthropic Messages API], opens a streaming (`stream: true`)
//! request over [`reqwest`], and decodes the server-sent-event response into a
//! stream of typed [`DeltaEvent`]s. The GUI-bound wiring - the Tauri command,
//! the per-conversation events, and resolving the API key from the environment -
//! lives in the application binary, which constructs an [`AnthropicClient`] with
//! a key handed *in*; this crate never reads the environment.
//!
//! The parts most likely to break silently against a real server - the request
//! shape and the SSE framing - are pure functions covered by ordinary unit
//! tests: [`build_request_body`] and the [`SseDecoder`] / [`parse_sse_block`]
//! parser, mirroring the pattern in `vibbi-browser::cdp`.
//!
//! Start at [`AnthropicClient`] and the [`Provider`] trait.
//!
//! [Anthropic Messages API]: https://docs.anthropic.com/en/api/messages

mod error;
mod provider;
mod request;
mod sse;
mod types;

pub use crate::error::ChatError;
pub use crate::provider::{
    AnthropicClient, DeltaStream, Provider, ANTHROPIC_BASE_URL, DEFAULT_MODEL,
};
pub use crate::request::build_request_body;
pub use crate::sse::{parse_sse_block, SseDecoder};
pub use crate::types::{ChatMessage, DeltaEvent, RequestOptions, Role};
