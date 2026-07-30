//! Chrome `DevTools` Protocol message construction and response parsing.
//!
//! This module is the pure, GUI-free half of the browser control API: it builds
//! the `(method, params)` pairs for the CDP commands the app drives an embedded
//! webview with, and it extracts the useful value out of each command's JSON
//! reply. It performs no IO and touches no `unsafe` COM - the Tauri binary owns
//! the `ICoreWebView2::CallDevToolsProtocolMethod` invocation and hands the raw
//! reply string back here to parse.
//!
//! Keeping the wire shapes here means they are covered by ordinary unit tests
//! that fail the moment a method name or a parameter key drifts, which is the
//! part most likely to break silently against a real browser.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// The JavaScript expression whose result is one browser DOM snapshot.
///
/// The serialized outer HTML of the document element, which round-trips the
/// live DOM (including script-mutated state) rather than the original source.
const DOM_SNAPSHOT_EXPRESSION: &str = "document.documentElement.outerHTML";

/// A single Chrome `DevTools` Protocol method invocation.
///
/// `method` is the CDP method name (for example `Runtime.evaluate`); `params`
/// is that method's parameter object already serialized to a JSON string, ready
/// to hand to `CallDevToolsProtocolMethod`. Building the string here guarantees
/// the parameters are valid JSON with every embedded value correctly escaped.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CdpCall {
    /// The CDP method name.
    pub method: &'static str,
    /// The method's parameter object, serialized as a JSON string.
    pub params: String,
}

impl CdpCall {
    /// Builds a call for `method` from the parameter object `params`.
    fn new(method: &'static str, params: &Value) -> Self {
        Self {
            method,
            params: params.to_string(),
        }
    }
}

/// A failure interpreting a CDP command reply.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum CdpError {
    /// The reply was not valid JSON.
    #[error("parse CDP reply")]
    Parse(#[from] serde_json::Error),
    /// The evaluated script raised an exception, whose text is carried here.
    #[error("script evaluation threw: {0}")]
    Evaluation(String),
    /// A field the reply was expected to carry was absent.
    #[error("CDP reply missing field: {0}")]
    MissingField(&'static str),
    /// A field was present but held an unexpected JSON type.
    #[error("CDP reply field had unexpected type: {0}")]
    UnexpectedType(&'static str),
}

/// Builds a `Runtime.evaluate` call for the JavaScript expression `js`.
///
/// The value is returned by value (deep-serialized into the reply) and any
/// returned promise is awaited, so the reply carries the resolved value.
#[must_use]
pub fn eval_call(js: &str) -> CdpCall {
    CdpCall::new(
        "Runtime.evaluate",
        &json!({
            "expression": js,
            "returnByValue": true,
            "awaitPromise": true,
        }),
    )
}

/// Builds the `Runtime.evaluate` call that captures a DOM/text snapshot.
///
/// Evaluates [`DOM_SNAPSHOT_EXPRESSION`], so the reply carries the document's
/// serialized outer HTML as a string.
#[must_use]
pub fn dom_snapshot_call() -> CdpCall {
    eval_call(DOM_SNAPSHOT_EXPRESSION)
}

/// Builds the `Page.captureScreenshot` call, requesting PNG output.
///
/// The reply carries the image as base64 under `data`; see
/// [`parse_screenshot_data`].
#[must_use]
pub fn screenshot_call() -> CdpCall {
    CdpCall::new("Page.captureScreenshot", &json!({ "format": "png" }))
}

/// Builds the press/release `Input.dispatchMouseEvent` pair for a left click at
/// `(x, y)` in the page's CSS-pixel coordinate space.
///
/// A click is two events: the returned calls must be dispatched in order.
#[must_use]
pub fn click_calls(x: f64, y: f64) -> Vec<CdpCall> {
    vec![
        CdpCall::new(
            "Input.dispatchMouseEvent",
            &json!({
                "type": "mousePressed",
                "x": x,
                "y": y,
                "button": "left",
                "buttons": 1,
                "clickCount": 1,
            }),
        ),
        CdpCall::new(
            "Input.dispatchMouseEvent",
            &json!({
                "type": "mouseReleased",
                "x": x,
                "y": y,
                "button": "left",
                "buttons": 0,
                "clickCount": 1,
            }),
        ),
    ]
}

/// Builds one `Input.dispatchKeyEvent` `char` event per character of `text`.
///
/// A `char` event inserts the character as if typed, which handles printable
/// text without per-key virtual-key-code mapping; the calls must be dispatched
/// in order. Iterating by `char` keeps multi-byte code points one event each.
#[must_use]
pub fn type_calls(text: &str) -> Vec<CdpCall> {
    text.chars()
        .map(|c| {
            CdpCall::new(
                "Input.dispatchKeyEvent",
                &json!({
                    "type": "char",
                    "text": c.to_string(),
                }),
            )
        })
        .collect()
}

/// Extracts the evaluated value from a `Runtime.evaluate` reply.
///
/// Returns the resolved value, or [`Value::Null`] when the expression produced
/// no value (for example `undefined`).
///
/// # Errors
/// Returns [`CdpError::Parse`] if `reply` is not valid JSON,
/// [`CdpError::Evaluation`] if the script threw, and
/// [`CdpError::MissingField`] if the reply carries no `result` object.
pub fn parse_eval_value(reply: &str) -> Result<Value, CdpError> {
    let root: Value = serde_json::from_str(reply)?;
    if let Some(details) = root.get("exceptionDetails") {
        return Err(CdpError::Evaluation(exception_text(details)));
    }
    let result = root.get("result").ok_or(CdpError::MissingField("result"))?;
    Ok(result.get("value").cloned().unwrap_or(Value::Null))
}

/// Extracts the DOM snapshot string from a [`dom_snapshot_call`] reply.
///
/// # Errors
/// Returns the same errors as [`parse_eval_value`], plus
/// [`CdpError::UnexpectedType`] if the evaluated value is not a string.
pub fn parse_dom_snapshot(reply: &str) -> Result<String, CdpError> {
    match parse_eval_value(reply)? {
        Value::String(html) => Ok(html),
        _ => Err(CdpError::UnexpectedType("result.value")),
    }
}

/// Extracts the base64 PNG payload from a [`screenshot_call`] reply.
///
/// # Errors
/// Returns [`CdpError::Parse`] if `reply` is not valid JSON, and
/// [`CdpError::MissingField`] if it carries no string `data` field.
pub fn parse_screenshot_data(reply: &str) -> Result<String, CdpError> {
    let root: Value = serde_json::from_str(reply)?;
    root.get("data")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or(CdpError::MissingField("data"))
}

/// Renders a CDP `exceptionDetails` object into a one-line message, preferring
/// the thrown value's description and falling back to the exception text.
fn exception_text(details: &Value) -> String {
    if let Some(desc) = details
        .get("exception")
        .and_then(|e| e.get("description"))
        .and_then(Value::as_str)
    {
        return desc.to_owned();
    }
    details
        .get("text")
        .and_then(Value::as_str)
        .unwrap_or("unknown evaluation error")
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Parses a call's `params` back into a `Value` for shape assertions.
    fn params_of(call: &CdpCall) -> Value {
        serde_json::from_str(&call.params).expect("params are valid JSON")
    }

    #[test]
    fn eval_call_has_evaluate_shape() {
        let call = eval_call("1 + 1");
        assert_eq!(call.method, "Runtime.evaluate");
        let p = params_of(&call);
        assert_eq!(p["expression"], "1 + 1");
        assert_eq!(p["returnByValue"], true);
        assert_eq!(p["awaitPromise"], true);
    }

    #[test]
    fn eval_call_escapes_embedded_quotes() {
        // A script containing quotes and a newline must survive as one JSON
        // string, not break the params object.
        let js = "console.log(\"a\\nb\")";
        let call = eval_call(js);
        let p = params_of(&call);
        assert_eq!(p["expression"], js);
    }

    #[test]
    fn dom_snapshot_call_evaluates_outer_html() {
        let call = dom_snapshot_call();
        assert_eq!(call.method, "Runtime.evaluate");
        assert_eq!(params_of(&call)["expression"], DOM_SNAPSHOT_EXPRESSION);
    }

    #[test]
    fn screenshot_call_requests_png() {
        let call = screenshot_call();
        assert_eq!(call.method, "Page.captureScreenshot");
        assert_eq!(params_of(&call)["format"], "png");
    }

    #[test]
    fn click_dispatches_press_then_release() {
        let calls = click_calls(12.0, 34.0);
        assert_eq!(calls.len(), 2);
        for call in &calls {
            assert_eq!(call.method, "Input.dispatchMouseEvent");
            let p = params_of(call);
            assert_eq!(p["x"], 12.0);
            assert_eq!(p["y"], 34.0);
            assert_eq!(p["button"], "left");
        }
        assert_eq!(params_of(&calls[0])["type"], "mousePressed");
        assert_eq!(params_of(&calls[0])["buttons"], 1);
        assert_eq!(params_of(&calls[1])["type"], "mouseReleased");
        assert_eq!(params_of(&calls[1])["buttons"], 0);
    }

    #[test]
    fn type_emits_one_char_event_per_code_point() {
        // "aé€" is three code points but more than three bytes; there must be
        // exactly one event per code point, each a `char` event.
        let calls = type_calls("aé€");
        assert_eq!(calls.len(), 3);
        for call in &calls {
            assert_eq!(call.method, "Input.dispatchKeyEvent");
            assert_eq!(params_of(call)["type"], "char");
        }
        assert_eq!(params_of(&calls[0])["text"], "a");
        assert_eq!(params_of(&calls[1])["text"], "é");
        assert_eq!(params_of(&calls[2])["text"], "€");
    }

    #[test]
    fn type_empty_text_emits_no_events() {
        assert!(type_calls("").is_empty());
    }

    #[test]
    fn parse_eval_value_extracts_the_value() {
        let reply = r#"{"result":{"type":"number","value":42}}"#;
        assert_eq!(parse_eval_value(reply).expect("value"), json!(42));
    }

    #[test]
    fn parse_eval_value_is_null_when_no_value() {
        let reply = r#"{"result":{"type":"undefined"}}"#;
        assert_eq!(parse_eval_value(reply).expect("value"), Value::Null);
    }

    #[test]
    fn parse_eval_value_reports_thrown_exception() {
        let reply = r#"{"exceptionDetails":{"text":"Uncaught",
            "exception":{"description":"ReferenceError: x is not defined"}},
            "result":{"type":"object"}}"#;
        match parse_eval_value(reply) {
            Err(CdpError::Evaluation(msg)) => {
                assert!(msg.contains("ReferenceError"), "got {msg}");
            }
            other => panic!("expected Evaluation error, got {other:?}"),
        }
    }

    #[test]
    fn parse_eval_value_rejects_non_json() {
        assert!(matches!(
            parse_eval_value("not json"),
            Err(CdpError::Parse(_))
        ));
    }

    #[test]
    fn parse_eval_value_requires_result() {
        assert!(matches!(
            parse_eval_value("{}"),
            Err(CdpError::MissingField("result"))
        ));
    }

    #[test]
    fn parse_dom_snapshot_returns_the_html_string() {
        let reply = r#"{"result":{"type":"string","value":"<html><body>hi</body></html>"}}"#;
        assert_eq!(
            parse_dom_snapshot(reply).expect("html"),
            "<html><body>hi</body></html>"
        );
    }

    #[test]
    fn parse_dom_snapshot_rejects_non_string_value() {
        let reply = r#"{"result":{"type":"number","value":7}}"#;
        assert!(matches!(
            parse_dom_snapshot(reply),
            Err(CdpError::UnexpectedType("result.value"))
        ));
    }

    #[test]
    fn parse_screenshot_extracts_base64_data() {
        let reply = r#"{"data":"aVZCT1J3MEtHZ28="}"#;
        assert_eq!(
            parse_screenshot_data(reply).expect("data"),
            "aVZCT1J3MEtHZ28="
        );
    }

    #[test]
    fn parse_screenshot_requires_data_field() {
        assert!(matches!(
            parse_screenshot_data("{}"),
            Err(CdpError::MissingField("data"))
        ));
    }
}
