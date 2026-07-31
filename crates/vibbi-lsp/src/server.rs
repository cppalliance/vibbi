//! A running language-server child process speaking JSON-RPC over stdio.
//!
//! [`LspServer::spawn`] launches the server, streams each framed message from
//! its stdout to a caller-supplied callback on a dedicated reader thread, and
//! forwards outgoing messages to its stdin. Threading is contained: [`shutdown`]
//! (or drop) kills the child and joins the reader, so neither the process nor
//! the thread outlives the session.
//!
//! [`shutdown`]: LspServer::shutdown

use std::io::{self, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::thread::JoinHandle;

use crate::error::LspError;
use crate::frame::{encode_frame, read_frame};

/// Applies the Windows `CREATE_NO_WINDOW` creation flag so a console-subsystem
/// child (a language server, or the `taskkill`/`cmd` helpers) does not pop its
/// own console window when spawned from vibbi's GUI (`windows_subsystem`)
/// process. A no-op on other platforms.
#[cfg_attr(not(windows), allow(unused_variables))]
fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // winbase.h CREATE_NO_WINDOW: run without allocating a console.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
}

/// A handle to a spawned language server and its reader thread.
pub struct LspServer {
    child: Child,
    stdin: ChildStdin,
    reader: Option<JoinHandle<()>>,
}

impl LspServer {
    /// Spawns `program` with `args` in `cwd`, streaming each decoded message
    /// from its stdout to `on_message` on a reader thread. `on_message` is
    /// called once per JSON-RPC message (the raw JSON string); the reader stops
    /// when the server closes its stdout.
    ///
    /// stderr is discarded (a server's diagnostics log is not part of the
    /// protocol and would otherwise leak to the console).
    ///
    /// # Errors
    /// Returns [`LspError::Spawn`] if the process cannot start, or
    /// [`LspError::Pipe`] if its stdin/stdout cannot be captured.
    pub fn spawn<F>(
        program: &str,
        args: &[&str],
        cwd: &Path,
        on_message: F,
    ) -> Result<Self, LspError>
    where
        F: Fn(String) + Send + 'static,
    {
        let mut command = Command::new(program);
        command
            .args(args)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        hide_console(&mut command);
        let mut child = command.spawn().map_err(LspError::Spawn)?;

        let stdin = child.stdin.take().ok_or(LspError::Pipe)?;
        let stdout = child.stdout.take().ok_or(LspError::Pipe)?;

        let reader = std::thread::spawn(move || {
            let mut buffered = BufReader::new(stdout);
            // Stops at end of stream (server exited) or a malformed frame, since
            // both make `read_frame` yield a non-`Ok(Some(_))` and end the loop.
            while let Ok(Some(message)) = read_frame(&mut buffered) {
                on_message(message);
            }
        });

        Ok(Self {
            child,
            stdin,
            reader: Some(reader),
        })
    }

    /// Sends one JSON-RPC `message` to the server, framed with its header.
    ///
    /// # Errors
    /// Returns an [`io::Error`] if the write to the server's stdin fails (e.g.
    /// the server has exited).
    pub fn send(&mut self, message: &str) -> io::Result<()> {
        self.stdin.write_all(&encode_frame(message))?;
        self.stdin.flush()
    }

    /// Terminates the server and joins its reader thread. Idempotent-ish: safe
    /// to call once; the reader is taken so a second call does nothing.
    ///
    /// On Windows the server may be launched through a `cmd /c` shim (the npm
    /// `typescript-language-server.cmd`), which spawns the real server as a
    /// grandchild that `Child::kill` would orphan. The whole process tree is
    /// killed by id first so no grandchild survives.
    pub fn shutdown(&mut self) {
        #[cfg(windows)]
        {
            let pid = self.child.id();
            let mut kill = Command::new("taskkill");
            kill.args(["/T", "/F", "/PID", &pid.to_string()])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            hide_console(&mut kill);
            let _ = kill.status();
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        if let Some(reader) = self.reader.take() {
            let _ = reader.join();
        }
    }
}

impl Drop for LspServer {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spawning_a_missing_program_reports_a_spawn_error() {
        // A program that cannot exist on PATH exercises the spawn failure path
        // portably (no reliance on a real language server being installed).
        let result = LspServer::spawn(
            "vibbi-nonexistent-language-server-xyz",
            &[],
            Path::new("."),
            |_| {},
        );
        assert!(matches!(result, Err(LspError::Spawn(_))));
    }
}
