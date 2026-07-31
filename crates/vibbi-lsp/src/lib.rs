//! Language-server host for vibbi: spawns a language server, speaks the LSP
//! base protocol (JSON-RPC framed with `Content-Length` headers) over its
//! stdio, and bridges messages to and from a caller.
//!
//! The messages themselves are treated as opaque JSON strings - this crate does
//! not model the protocol, only its transport - so the `CodeMirror` LSP client
//! on the frontend owns the request/response semantics. Start at [`LspServer`];
//! the framing codec ([`encode_frame`], [`read_frame`]) is exposed for reuse.

mod error;
mod frame;
mod server;

pub use crate::error::LspError;
pub use crate::frame::{encode_frame, read_frame};
pub use crate::server::LspServer;
