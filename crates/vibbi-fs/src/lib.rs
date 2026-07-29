//! Filesystem access for vibbi: the multi-root workspace model, directory
//! listing, read/write, a `notify` file watcher, and persistence of both the
//! open roots and the editor shell layout.
//!
//! [`workspace`] holds the security boundary: a [`workspace::Workspace`] is a
//! set of permitted roots, and every path validated against it before a read,
//! write, or listing runs. [`search`] runs a ripgrep-style recursive search
//! across those same roots. [`watcher`] wraps `notify` to stream change events
//! per root. [`layout`] persists the opaque Dockview layout.

pub mod layout;
pub mod search;
pub mod watcher;
pub mod workspace;
