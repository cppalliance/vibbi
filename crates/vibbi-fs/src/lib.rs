//! Filesystem access for vibbi: directory listing, read/write, a `notify`
//! file watcher, and persistence of the editor shell layout.
//!
//! Mostly a skeleton crate for now. The read/write, watcher, and search APIs
//! land in a later milestone; this establishes the crate boundary and its
//! dependency on [`vibbi_core`]. The [`layout`] module is the first working
//! surface: it persists the Dockview layout to the application config
//! directory.

pub mod layout;

/// Placeholder module for the read/write and directory-listing surface.
pub mod files {}

/// Placeholder module for the `notify`-based file watcher.
pub mod watcher {}
