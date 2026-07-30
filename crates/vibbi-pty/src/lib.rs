//! Terminal host for vibbi via `portable-pty`.
//!
//! Spawns the user's shell in a pseudo-terminal, streams its output to a
//! caller-supplied callback from a dedicated reader thread, and forwards input
//! and resize requests. The threading is contained entirely within a
//! [`PtySession`]: dropping the session terminates the child and joins the
//! reader thread, so neither a process nor a thread outlives it.
//!
//! Start at [`PtySession`]; pick the shell with [`ShellConfig`], or list the
//! system's shell profiles with [`available_profiles`].

mod error;
mod profile;
mod session;
mod shell;

pub use crate::error::Error;
pub use crate::profile::{available_profiles, shell_for_profile, ShellProfile};
pub use crate::session::PtySession;
pub use crate::shell::{default_shell_program, ShellConfig};
