//! A single pseudo-terminal session and its output reader thread.

use std::fmt;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};

use crate::error::Error;
use crate::shell::ShellConfig;

/// The pty input writer, shared between the caller's [`write`](PtySession::write)
/// path and the reader thread's Windows cursor-report responder.
type SharedWriter = Arc<Mutex<Box<dyn Write + Send>>>;

/// A live PTY session: a spawned shell plus the threads and handles that carry
/// its bytes.
///
/// The session owns its shell child, the master side of the pty, the input
/// writer, and a dedicated reader thread that delivers output bytes to the
/// callback supplied at [`spawn`](PtySession::spawn). Writing input and
/// resizing take `&mut self`; the caller serializes access (the app holds the
/// session behind a lock), so no interior synchronization is needed here.
///
/// Dropping a session terminates its child and joins the reader thread, so a
/// dropped session leaks neither a process nor a thread. Call
/// [`close`](PtySession::close) to observe any termination error.
pub struct PtySession {
    child: Box<dyn Child + Send + Sync>,
    /// The master side, held in an `Option` so [`close`](PtySession::close) can
    /// drop it to close the pty and let the reader thread reach end-of-file.
    master: Option<Box<dyn MasterPty + Send>>,
    /// The input writer, shared with the reader thread so it can answer the
    /// `ConPTY` startup cursor-position query on Windows.
    writer: SharedWriter,
    reader: Option<JoinHandle<()>>,
    cols: u16,
    rows: u16,
}

impl PtySession {
    /// Spawns `shell` in a new pty sized `cols` by `rows`, streaming its output
    /// to `on_output`.
    ///
    /// `on_output` is invoked on a dedicated reader thread, once per chunk of
    /// bytes read from the pty, until the shell exits and the pty reaches
    /// end-of-file. The bytes are raw terminal output and are not guaranteed to
    /// fall on UTF-8 boundaries.
    ///
    /// # Errors
    /// Returns [`Error::OpenPty`] if the pty cannot be opened, [`Error::Spawn`]
    /// if the shell cannot be launched, or [`Error::Handle`] if the pty's
    /// reader or writer cannot be acquired.
    pub fn spawn<F>(shell: &ShellConfig, cols: u16, rows: u16, on_output: F) -> Result<Self, Error>
    where
        F: FnMut(Vec<u8>) + Send + 'static,
    {
        let size = pty_size(cols, rows);
        let pair = native_pty_system()
            .openpty(size)
            .map_err(|e| Error::OpenPty(format!("{e:#}")))?;

        let mut command = CommandBuilder::new(&shell.program);
        command.args(&shell.args);
        // Inherit the parent environment and working directory so the shell
        // behaves like the user's own: `CommandBuilder` otherwise starts with an
        // empty environment, which leaves a Windows shell unable to resolve even
        // its own system paths and produces no output.
        for (key, value) in std::env::vars_os() {
            command.env(key, value);
        }
        if let Ok(cwd) = std::env::current_dir() {
            command.cwd(cwd);
        }
        let mut child = pair
            .slave
            .spawn_command(command)
            .map_err(|e| Error::Spawn {
                program: shell.program.clone(),
                message: format!("{e:#}"),
            })?;
        // Drop the slave once the child holds it: the reader then reaches EOF as
        // soon as the child exits, rather than blocking forever on our own copy.
        drop(pair.slave);

        // Acquire the reader and writer handles. If either fails the child is
        // already spawned but not yet owned by a session, so terminate and reap
        // it before returning: no reader thread exists yet, so the process would
        // otherwise be orphaned.
        let handles = pair
            .master
            .try_clone_reader()
            .and_then(|reader| pair.master.take_writer().map(|writer| (reader, writer)))
            .map_err(|e| Error::Handle(format!("{e:#}")));
        let (reader, writer) = match handles {
            Ok(handles) => handles,
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(err);
            }
        };
        let writer: SharedWriter = Arc::new(Mutex::new(writer));

        let reader = spawn_reader(reader, Arc::clone(&writer), on_output);

        Ok(Self {
            child,
            master: Some(pair.master),
            writer,
            reader: Some(reader),
            cols,
            rows,
        })
    }

    /// Writes `data` to the pty as shell input.
    ///
    /// A no-op on a closed session.
    ///
    /// # Errors
    /// Returns [`Error::Write`] if the bytes cannot be written or flushed.
    pub fn write(&mut self, data: &[u8]) -> Result<(), Error> {
        let mut writer = self.writer.lock().map_err(|_| Error::WriterPoisoned)?;
        writer.write_all(data).map_err(Error::Write)?;
        writer.flush().map_err(Error::Write)
    }

    /// Resizes the pty to `cols` by `rows`, updating the reported size.
    ///
    /// A no-op on a closed session.
    ///
    /// # Errors
    /// Returns [`Error::Resize`] if the underlying resize fails.
    pub fn resize(&mut self, cols: u16, rows: u16) -> Result<(), Error> {
        if let Some(master) = self.master.as_ref() {
            master
                .resize(pty_size(cols, rows))
                .map_err(|e| Error::Resize(format!("{e:#}")))?;
        }
        self.cols = cols;
        self.rows = rows;
        Ok(())
    }

    /// Returns the pty's current size as `(cols, rows)`.
    #[must_use]
    pub fn size(&self) -> (u16, u16) {
        (self.cols, self.rows)
    }

    /// Terminates the shell child and joins the reader thread.
    ///
    /// Idempotent: closing an already-closed session is a no-op. After this
    /// returns the child process is signalled and reaped and the reader thread
    /// has ended.
    ///
    /// # Errors
    /// Returns [`Error::Kill`] if the child cannot be signalled.
    pub fn close(&mut self) -> Result<(), Error> {
        // Already closed: the reader handle is taken only here, so its absence
        // marks a closed session. Killing a reaped child again would error.
        if self.reader.is_none() {
            return Ok(());
        }
        let result = self.child.kill().map_err(Error::Kill);
        // Reap the child so a terminated process leaves no zombie.
        let _ = self.child.wait();
        // Drop the master to close the pty: on Windows ConPTY the reader only
        // reaches end-of-file once the pseudoconsole is closed, so joining
        // before this drop would block forever.
        self.master = None;
        // The reader thread now sees EOF and ends; join it so none outlives the
        // session.
        if let Some(handle) = self.reader.take() {
            let _ = handle.join();
        }
        result
    }
}

impl fmt::Debug for PtySession {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PtySession")
            .field("cols", &self.cols)
            .field("rows", &self.rows)
            .field("reader_running", &self.reader.is_some())
            .finish_non_exhaustive()
    }
}

impl Drop for PtySession {
    fn drop(&mut self) {
        let _ = self.close();
    }
}

/// Spawns the reader thread that pumps pty output into `on_output` until EOF.
///
/// On Windows the thread also answers `ConPTY`'s startup cursor-position query
/// (`ESC[6n`): `portable-pty` opens the pseudoconsole with
/// `PSEUDOCONSOLE_INHERIT_CURSOR`, so `ConPTY` emits the query and blocks all
/// child output until the host replies with a cursor report. `writer` is the
/// shared input handle used to send that reply.
fn spawn_reader<F>(
    mut reader: Box<dyn Read + Send>,
    writer: SharedWriter,
    mut on_output: F,
) -> JoinHandle<()>
where
    F: FnMut(Vec<u8>) + Send + 'static,
{
    std::thread::spawn(move || {
        #[cfg(windows)]
        let mut scanner = DsrScanner::new();
        // The writer is retained for the thread's lifetime only to answer the
        // cursor query on Windows; on other platforms it is intentionally idle.
        #[cfg(not(windows))]
        let _ = &writer;
        let mut buf = [0u8; 4096];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let chunk = &buf[..n];
                    #[cfg(windows)]
                    respond_to_cursor_query(&writer, scanner.scan(chunk));
                    on_output(chunk.to_vec());
                }
                Err(err) if err.kind() == std::io::ErrorKind::Interrupted => {}
                Err(_) => break,
            }
        }
    })
}

/// The cursor-position report answering `ConPTY`'s startup query: row 1, column 1.
#[cfg(windows)]
const CURSOR_REPORT: &[u8] = b"\x1b[1;1R";

/// Writes `count` cursor reports to `writer`, unblocking `ConPTY` once per query.
#[cfg(windows)]
fn respond_to_cursor_query(writer: &SharedWriter, count: usize) {
    if count == 0 {
        return;
    }
    if let Ok(mut writer) = writer.lock() {
        for _ in 0..count {
            let _ = writer.write_all(CURSOR_REPORT);
        }
        let _ = writer.flush();
    }
}

/// A streaming scanner for `ConPTY`'s `ESC[6n` cursor-position query.
///
/// Counts the queries in a byte stream fed one chunk at a time, carrying up to
/// three trailing bytes between chunks so a query split across a read boundary
/// is still detected exactly once.
#[cfg(windows)]
struct DsrScanner {
    tail: Vec<u8>,
}

#[cfg(windows)]
impl DsrScanner {
    /// The four bytes of a Device Status Report cursor-position query.
    const QUERY: &'static [u8] = b"\x1b[6n";

    /// Creates a scanner with no carried-over bytes.
    fn new() -> Self {
        Self { tail: Vec::new() }
    }

    /// Feeds `chunk` and returns how many complete queries it completed,
    /// including any that began in a previous chunk.
    fn scan(&mut self, chunk: &[u8]) -> usize {
        let mut window = std::mem::take(&mut self.tail);
        window.extend_from_slice(chunk);

        let mut count = 0;
        let mut idx = 0;
        while let Some(pos) = find(&window[idx..], Self::QUERY) {
            count += 1;
            idx += pos + Self::QUERY.len();
        }

        // Carry the last few bytes so a query straddling the next chunk boundary
        // is completed rather than missed or double-counted.
        let keep = Self::QUERY.len() - 1;
        let start = window.len().saturating_sub(keep).max(idx);
        self.tail = window[start..].to_vec();
        count
    }
}

/// Returns the first index of `needle` within `haystack`, if present.
#[cfg(windows)]
fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

/// Builds a [`PtySize`] from a column and row count, leaving the pixel
/// dimensions unset (the shell and applications read the character grid).
fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    use super::*;

    /// A long-lived interactive shell that stays open until terminated.
    fn interactive_shell() -> ShellConfig {
        if cfg!(windows) {
            ShellConfig::new("cmd.exe")
        } else {
            ShellConfig::new("/bin/sh")
        }
    }

    /// The bytes that make an interactive shell echo `marker` and emit it.
    fn echo_command(marker: &str) -> String {
        if cfg!(windows) {
            format!("echo {marker}\r\n")
        } else {
            format!("echo {marker}\n")
        }
    }

    #[test]
    fn echoed_output_reaches_the_callback() {
        // Drive an interactive shell rather than spawning a one-shot `echo`:
        // a process that exits immediately races ConPTY teardown, which can
        // deliver only its startup handshake before end-of-file. Writing to a
        // live shell exercises the same input -> output -> callback path
        // without that race.
        let marker = "vibbi-test";
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        let mut session = PtySession::spawn(&interactive_shell(), 80, 24, move |bytes| {
            // A closed receiver (test already finished) is not an error here.
            let _ = tx.send(bytes);
        })
        .expect("spawn interactive pty");

        session
            .write(echo_command(marker).as_bytes())
            .expect("write echo command");

        let deadline = Instant::now() + Duration::from_secs(10);
        let mut collected = Vec::new();
        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(250)) {
                Ok(mut chunk) => {
                    collected.append(&mut chunk);
                    if String::from_utf8_lossy(&collected).contains(marker) {
                        break;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }

        let text = String::from_utf8_lossy(&collected);
        assert!(
            text.contains(marker),
            "expected {marker:?} in pty output, got: {text:?}"
        );
        session.close().expect("close pty");
    }

    #[test]
    fn resize_updates_the_reported_size() {
        let counter = Arc::new(Mutex::new(0usize));
        let sink = Arc::clone(&counter);
        let mut session = PtySession::spawn(&interactive_shell(), 80, 24, move |bytes| {
            if let Ok(mut n) = sink.lock() {
                *n += bytes.len();
            }
        })
        .expect("spawn interactive pty");

        assert_eq!(session.size(), (80, 24));
        session.resize(120, 40).expect("resize pty");
        assert_eq!(session.size(), (120, 40));

        session.close().expect("close pty");
    }

    #[test]
    fn close_terminates_the_session_cleanly() {
        let mut session = PtySession::spawn(&interactive_shell(), 80, 24, |_bytes| {})
            .expect("spawn interactive pty");

        let started = Instant::now();
        session.close().expect("close pty");
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "close should return promptly once the child is terminated"
        );

        // Closing again is a no-op and must not error.
        session.close().expect("second close is a no-op");
    }

    #[cfg(windows)]
    #[test]
    fn dsr_scanner_counts_queries_across_chunk_boundaries() {
        let mut scanner = DsrScanner::new();
        // A whole query in one chunk.
        assert_eq!(scanner.scan(b"prefix\x1b[6nsuffix"), 1);
        // Two queries in one chunk.
        assert_eq!(scanner.scan(b"\x1b[6nmid\x1b[6n"), 2);
        // No query, but a partial tail that must not false-positive.
        assert_eq!(scanner.scan(b"idle\x1b["), 0);
        // The tail completes the query begun in the previous chunk.
        assert_eq!(scanner.scan(b"6n done"), 1);
    }
}
