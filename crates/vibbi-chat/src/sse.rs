//! The pure server-sent-event decoder for the Anthropic Messages stream.
//!
//! Anthropic streams the response as SSE frames separated by a blank line, each
//! frame an `event:` line and a `data:` line whose payload is one JSON object
//! carrying a `type` discriminant (`message_start`, `content_block_delta` with a
//! `text_delta`, `message_delta`, `message_stop`, `error`, plus `ping` and the
//! `content_block_*` bookkeeping frames). This module turns those raw bytes into
//! ordered [`DeltaEvent`]s and performs no IO, so the framing - the part most
//! likely to drift against a real server - is covered by ordinary unit tests.
//!
//! [`SseDecoder`] is stateful and tolerates frames split across arbitrary chunk
//! boundaries; [`parse_sse_block`] is a convenience that decodes one whole
//! buffer at once.

use serde_json::Value;

use crate::types::DeltaEvent;

/// An incremental decoder from raw SSE bytes to [`DeltaEvent`]s.
///
/// Feed decoded UTF-8 text with [`push`](SseDecoder::push) as it arrives; it
/// buffers a partial trailing frame and returns only the events for frames that
/// are now complete. Call [`finish`](SseDecoder::finish) once the stream ends to
/// flush any final frame that was not terminated by a blank line.
#[derive(Debug, Default)]
pub struct SseDecoder {
    /// Text received but not yet split into a complete frame. Newlines are
    /// normalized to `\n` on entry so the frame boundary is always `\n\n`.
    buf: String,
}

impl SseDecoder {
    /// Returns a decoder with an empty buffer.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Feeds `chunk` and returns the events for every frame it completed.
    ///
    /// A frame straddling two chunks is held until the chunk that closes it, so
    /// callers may pass network chunks of any size.
    pub fn push(&mut self, chunk: &str) -> Vec<DeltaEvent> {
        self.buf.push_str(&chunk.replace("\r\n", "\n"));

        let mut events = Vec::new();
        while let Some(pos) = self.buf.find("\n\n") {
            let frame: String = self.buf.drain(..pos + 2).collect();
            if let Some(event) = parse_frame(&frame) {
                events.push(event);
            }
        }
        events
    }

    /// Flushes any buffered frame not terminated by a blank line.
    ///
    /// Call once at end of stream; a well-formed Anthropic stream ends on a
    /// blank line so this usually returns nothing.
    pub fn finish(&mut self) -> Vec<DeltaEvent> {
        let rest = std::mem::take(&mut self.buf);
        parse_frame(&rest).into_iter().collect()
    }
}

/// Decodes a complete SSE buffer into ordered [`DeltaEvent`]s.
///
/// Equivalent to one [`SseDecoder::push`] followed by
/// [`SseDecoder::finish`]; use the decoder directly for streamed chunks.
#[must_use]
pub fn parse_sse_block(raw: &str) -> Vec<DeltaEvent> {
    let mut decoder = SseDecoder::new();
    let mut events = decoder.push(raw);
    events.extend(decoder.finish());
    events
}

/// Parses one SSE frame into a [`DeltaEvent`], or `None` for a frame that
/// carries no actionable event (a `ping`, a bookkeeping frame, a comment, or an
/// empty/unparseable payload).
fn parse_frame(frame: &str) -> Option<DeltaEvent> {
    let mut data = String::new();
    for line in frame.lines() {
        // SSE allows multiple `data:` lines per event, joined by newlines.
        if let Some(rest) = line.strip_prefix("data:") {
            let rest = rest.strip_prefix(' ').unwrap_or(rest);
            if !data.is_empty() {
                data.push('\n');
            }
            data.push_str(rest);
        }
    }

    if data.is_empty() || data == "[DONE]" {
        return None;
    }

    let json: Value = serde_json::from_str(&data).ok()?;
    frame_to_event(&json)
}

/// Maps one parsed SSE `data` object to a [`DeltaEvent`] by its `type` field.
fn frame_to_event(json: &Value) -> Option<DeltaEvent> {
    match json.get("type").and_then(Value::as_str)? {
        "message_start" => Some(DeltaEvent::MessageStart),
        "content_block_delta" => {
            let delta = json.get("delta")?;
            if delta.get("type").and_then(Value::as_str) == Some("text_delta") {
                let text = delta
                    .get("text")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned();
                Some(DeltaEvent::TextDelta { text })
            } else {
                None
            }
        }
        "message_stop" => Some(DeltaEvent::MessageStop),
        "error" => {
            let message = json
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("unknown error")
                .to_owned();
            Some(DeltaEvent::Error { message })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A representative Anthropic streaming exchange: start, a couple of text
    /// deltas, the bookkeeping and ping frames it interleaves, then stop.
    const FIXTURE: &str = concat!(
        "event: message_start\n",
        "data: {\"type\":\"message_start\",\"message\":{\"id\":\"msg_1\",\"role\":\"assistant\"}}\n\n",
        "event: content_block_start\n",
        "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\n\n",
        "event: ping\n",
        "data: {\"type\":\"ping\"}\n\n",
        "event: content_block_delta\n",
        "data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"Hello\"}}\n\n",
        "event: content_block_delta\n",
        "data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\", world\"}}\n\n",
        "event: content_block_stop\n",
        "data: {\"type\":\"content_block_stop\",\"index\":0}\n\n",
        "event: message_delta\n",
        "data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"}}\n\n",
        "event: message_stop\n",
        "data: {\"type\":\"message_stop\"}\n\n",
    );

    #[test]
    fn parses_fixture_into_ordered_deltas() {
        let events = parse_sse_block(FIXTURE);
        assert_eq!(
            events,
            vec![
                DeltaEvent::MessageStart,
                DeltaEvent::TextDelta {
                    text: "Hello".to_owned()
                },
                DeltaEvent::TextDelta {
                    text: ", world".to_owned()
                },
                DeltaEvent::MessageStop,
            ]
        );
    }

    #[test]
    fn text_deltas_concatenate_to_the_full_message() {
        let full: String = parse_sse_block(FIXTURE)
            .into_iter()
            .filter_map(|e| match e {
                DeltaEvent::TextDelta { text } => Some(text),
                _ => None,
            })
            .collect();
        assert_eq!(full, "Hello, world");
    }

    #[test]
    fn error_event_surfaces_as_an_error_delta() {
        let raw = concat!(
            "event: error\n",
            "data: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}\n\n",
        );
        assert_eq!(
            parse_sse_block(raw),
            vec![DeltaEvent::Error {
                message: "Overloaded".to_owned()
            }]
        );
    }

    #[test]
    fn crlf_frames_decode_the_same_as_lf() {
        let raw = "event: message_stop\r\ndata: {\"type\":\"message_stop\"}\r\n\r\n";
        assert_eq!(parse_sse_block(raw), vec![DeltaEvent::MessageStop]);
    }

    #[test]
    fn decoder_reassembles_a_frame_split_across_chunks() {
        let mut decoder = SseDecoder::new();
        // Split mid-JSON so neither half parses on its own.
        assert!(decoder
            .push("event: content_block_delta\ndata: {\"type\":\"content_bl")
            .is_empty());
        let mut events = decoder.push(
            "ock_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"Hi\"}}\n\n",
        );
        events.extend(decoder.finish());
        assert_eq!(
            events,
            vec![DeltaEvent::TextDelta {
                text: "Hi".to_owned()
            }]
        );
    }

    #[test]
    fn ping_and_bookkeeping_frames_yield_no_events() {
        let raw = concat!(
            "event: ping\ndata: {\"type\":\"ping\"}\n\n",
            "event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":0}\n\n",
        );
        assert!(parse_sse_block(raw).is_empty());
    }
}
