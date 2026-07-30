//! IPC-facing chat vocabulary: roles, messages, request options, delta events.
//!
//! Every type here derives [`serde`](serde) and [`specta::Type`] so the
//! application binary can generate TypeScript bindings for them in a later
//! slice. Wire-facing structs rename to `camelCase` and the tagged
//! [`DeltaEvent`] carries a `type` discriminant, so the frontend consumes them
//! without a normalization step.

use serde::{Deserialize, Serialize};

/// The author of a chat message, as the Anthropic Messages API names them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// A message from the end user.
    User,
    /// A message from the model.
    Assistant,
}

/// One turn in a conversation: who spoke and the text they sent.
///
/// The system prompt is not a message; it travels in [`RequestOptions::system`],
/// matching the Anthropic Messages API where `system` is a top-level field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ChatMessage {
    /// Who authored the turn.
    pub role: Role,
    /// The turn's text.
    pub content: String,
}

impl ChatMessage {
    /// Returns a user message carrying `content`.
    #[must_use]
    pub fn user(content: impl Into<String>) -> Self {
        Self {
            role: Role::User,
            content: content.into(),
        }
    }

    /// Returns an assistant message carrying `content`.
    #[must_use]
    pub fn assistant(content: impl Into<String>) -> Self {
        Self {
            role: Role::Assistant,
            content: content.into(),
        }
    }
}

/// Per-request knobs layered over a conversation.
///
/// `model`, when set, overrides the client's default model for one request.
/// `system` is the optional system prompt. `max_tokens` caps the response and
/// is required by the API, so it has a sensible non-zero [`Default`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RequestOptions {
    /// The maximum number of tokens to sample for the response.
    pub max_tokens: u32,
    /// An optional system prompt for the request.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system: Option<String>,
    /// An optional model override for this one request.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
}

impl Default for RequestOptions {
    fn default() -> Self {
        Self {
            max_tokens: 4096,
            system: None,
            model: None,
        }
    }
}

/// One decoded event from the streaming response.
///
/// Serialized as an internally tagged union under `type`, so the frontend reads
/// a discriminated union directly: `messageStart`, `textDelta`, `messageStop`,
/// `error`. The text deltas concatenated in arrival order form the full reply.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum DeltaEvent {
    /// The response message has begun.
    MessageStart,
    /// A chunk of assistant text to append to the in-flight message.
    TextDelta {
        /// The text fragment.
        text: String,
    },
    /// The response message is complete.
    MessageStop,
    /// The stream reported an error; carries the human-readable message.
    Error {
        /// The reported error message.
        message: String,
    },
}
