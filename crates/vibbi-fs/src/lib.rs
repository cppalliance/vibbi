//! Filesystem access for vibbi: directory listing, read/write, and a `notify`
//! file watcher, plus workspace-wide search.
//!
//! Skeleton crate. The read/write, watcher, and search APIs land in a later
//! milestone; this establishes the crate boundary and its dependency on
//! [`vibbi_core`].

/// Placeholder module for the read/write and directory-listing surface.
pub mod files {}

/// Placeholder module for the `notify`-based file watcher.
pub mod watcher {}
