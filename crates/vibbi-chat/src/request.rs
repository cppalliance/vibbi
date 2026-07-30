//! The pure Anthropic Messages request-body builder.

use serde_json::{json, Value};

use crate::types::{ChatMessage, RequestOptions};

/// Builds the JSON request body for a streaming Anthropic Messages call.
///
/// The shape matches the [Messages API]: a top-level `model`, `max_tokens`, and
/// `stream: true`, a `messages` array of `{role, content}` objects, and an
/// optional top-level `system` prompt (omitted when absent or blank). `model` is
/// the already-resolved model name; the builder performs no default resolution
/// so it stays a pure, table-testable function.
///
/// [Messages API]: https://docs.anthropic.com/en/api/messages
#[must_use]
pub fn build_request_body(
    model: &str,
    messages: &[ChatMessage],
    options: &RequestOptions,
) -> Value {
    let messages: Vec<Value> = messages
        .iter()
        .map(|m| {
            json!({
                "role": m.role,
                "content": m.content,
            })
        })
        .collect();

    let mut body = json!({
        "model": model,
        "max_tokens": options.max_tokens,
        "stream": true,
        "messages": messages,
    });

    if let Some(system) = options.system.as_deref() {
        if !system.is_empty() {
            body["system"] = json!(system);
        }
    }

    body
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_request_body_has_anthropic_shape() {
        let messages = vec![
            ChatMessage::user("Hi"),
            ChatMessage::assistant("Hello there"),
            ChatMessage::user("How are you?"),
        ];
        let options = RequestOptions {
            max_tokens: 256,
            system: Some("be terse".to_owned()),
            model: None,
        };

        let body = build_request_body("claude-opus-4-6", &messages, &options);

        assert_eq!(body["model"], "claude-opus-4-6");
        assert_eq!(body["stream"], true);
        assert_eq!(body["max_tokens"], 256);
        assert_eq!(body["system"], "be terse");

        let msgs = body["messages"].as_array().expect("messages is an array");
        assert_eq!(msgs.len(), 3);
        assert_eq!(msgs[0]["role"], "user");
        assert_eq!(msgs[0]["content"], "Hi");
        assert_eq!(msgs[1]["role"], "assistant");
        assert_eq!(msgs[1]["content"], "Hello there");
        assert_eq!(msgs[2]["role"], "user");
    }

    #[test]
    fn build_request_body_serializes_roles_lowercase() {
        let body = build_request_body("m", &[ChatMessage::user("x")], &RequestOptions::default());
        assert_eq!(body["messages"][0]["role"], "user");
    }

    #[test]
    fn build_request_body_omits_absent_or_blank_system() {
        let no_system = build_request_body("m", &[], &RequestOptions::default());
        assert!(no_system.get("system").is_none());
        assert_eq!(no_system["max_tokens"], 4096);

        let blank_system = build_request_body(
            "m",
            &[],
            &RequestOptions {
                max_tokens: 8,
                system: Some(String::new()),
                model: None,
            },
        );
        assert!(blank_system.get("system").is_none());
    }
}
