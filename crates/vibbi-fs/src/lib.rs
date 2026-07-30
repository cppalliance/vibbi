//! Filesystem access for vibbi: the multi-root workspace model, directory
//! listing, read/write, a `notify` file watcher, and persistence of both the
//! open roots and the editor shell layout.
//!
//! [`workspace`] holds the security boundary: a [`workspace::Workspace`] is a
//! set of permitted roots, and every path validated against it before a read,
//! write, or listing runs. [`search`] runs a ripgrep-style recursive search
//! across those same roots, and [`files`] enumerates every file in them for
//! quick-open. [`watcher`] wraps `notify` to stream change events
//! per root. [`layout`] persists the opaque Dockview layout, [`settings`]
//! persists the opaque user preferences (e.g. the selected theme), and
//! [`chat`] persists the chat panel's selected model (never the API key).

pub mod chat;
pub mod files;
pub mod git;
pub mod layout;
pub mod search;
pub mod settings;
pub mod watcher;
pub mod workspace;
