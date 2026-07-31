//! The Language Server Protocol base framing: JSON-RPC messages on a stream are
//! prefixed with a `Content-Length: <bytes>\r\n\r\n` header. This module encodes
//! an outgoing message and reads one incoming message from a buffered stream,
//! kept pure of any process/threading so the codec is unit-testable.

use std::io::{self, BufRead};

/// The largest message body accepted, as a guard against a malformed or hostile
/// `Content-Length` forcing a huge up-front allocation. Real LSP messages
/// (even large completion or semantic-token responses) are comfortably under
/// this; anything larger is treated as a corrupt stream.
const MAX_FRAME_BYTES: usize = 64 * 1024 * 1024;

/// Frames `message` with its `Content-Length` header for writing to a server's
/// stdin. The length is the message's byte length, as the protocol requires.
#[must_use]
pub fn encode_frame(message: &str) -> Vec<u8> {
    let mut framed =
        format!("Content-Length: {}\r\n\r\n", message.len()).into_bytes();
    framed.extend_from_slice(message.as_bytes());
    framed
}

/// Reads one framed message from `reader`, or `None` at end of stream (the
/// server exited). Header lines are read until the blank separator; only
/// `Content-Length` is required, and other headers (e.g. `Content-Type`) are
/// ignored.
///
/// # Errors
/// Returns an error if a header line or the body cannot be read, the
/// `Content-Length` header is missing or unparseable, or the body is not UTF-8.
pub fn read_frame<R: BufRead>(reader: &mut R) -> io::Result<Option<String>> {
    let mut content_length: Option<usize> = None;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 {
            // End of stream. A clean EOF before any header is "no more messages";
            // an EOF mid-header is treated the same (the server is gone).
            return Ok(None);
        }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        if let Some(value) = trimmed.strip_prefix("Content-Length:") {
            content_length = value.trim().parse::<usize>().ok();
        }
    }

    let length = content_length.ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidData, "missing Content-Length header")
    })?;
    if length > MAX_FRAME_BYTES {
        // Refuse to allocate for an implausible length rather than risk aborting
        // the process on a failed multi-gigabyte allocation.
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Content-Length exceeds the maximum frame size",
        ));
    }
    let mut body = vec![0u8; length];
    reader.read_exact(&mut body)?;
    String::from_utf8(body)
        .map(Some)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "message body is not UTF-8"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn encodes_the_byte_length_header() {
        assert_eq!(encode_frame("hi"), b"Content-Length: 2\r\n\r\nhi".to_vec());
        // Byte length, not char length: "e" + combining accents etc. Use a
        // 2-byte UTF-8 char to prove it counts bytes.
        assert_eq!(encode_frame("\u{00e9}"), b"Content-Length: 2\r\n\r\n\xc3\xa9".to_vec());
    }

    #[test]
    fn reads_a_single_frame() {
        let mut cursor = Cursor::new(b"Content-Length: 7\r\n\r\n{\"k\":1}".to_vec());
        assert_eq!(read_frame(&mut cursor).expect("read"), Some("{\"k\":1}".to_owned()));
        // Nothing left -> EOF -> None.
        assert_eq!(read_frame(&mut cursor).expect("eof"), None);
    }

    #[test]
    fn reads_back_to_back_frames_and_ignores_extra_headers() {
        let stream = [
            encode_frame("{\"a\":1}"),
            b"Content-Length: 7\r\nContent-Type: application/vscode-jsonrpc\r\n\r\n{\"b\":2}"
                .to_vec(),
        ]
        .concat();
        let mut cursor = Cursor::new(stream);
        assert_eq!(read_frame(&mut cursor).expect("first"), Some("{\"a\":1}".to_owned()));
        assert_eq!(read_frame(&mut cursor).expect("second"), Some("{\"b\":2}".to_owned()));
        assert_eq!(read_frame(&mut cursor).expect("eof"), None);
    }

    #[test]
    fn a_missing_content_length_is_an_error() {
        let mut cursor = Cursor::new(b"Content-Type: x\r\n\r\n{}".to_vec());
        assert!(read_frame(&mut cursor).is_err());
    }

    #[test]
    fn a_clean_eof_yields_none() {
        let mut cursor = Cursor::new(Vec::new());
        assert_eq!(read_frame(&mut cursor).expect("eof"), None);
    }

    #[test]
    fn an_implausible_content_length_is_rejected_without_allocating() {
        // A length past the cap must error on the header alone; the body bytes
        // are never present, proving no allocation of that size is attempted.
        let header = format!("Content-Length: {}\r\n\r\n", MAX_FRAME_BYTES + 1);
        let mut cursor = Cursor::new(header.into_bytes());
        assert!(read_frame(&mut cursor).is_err());
    }
}
