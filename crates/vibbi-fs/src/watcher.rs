//! A `notify`-based filesystem watcher, one per workspace root.
//!
//! [`RootWatcher::new`] starts a recursive watch on a root and calls a supplied
//! closure with a [`ChangeEvent`] for every create, modify, or remove beneath
//! it. The watcher owns a background thread inside `notify`; dropping the
//! [`RootWatcher`] stops the watch and joins that thread, so the app can add
//! and remove roots by inserting and dropping watchers.
//!
//! [`ChangeEvent`] is a small, serializable payload the Tauri layer emits to
//! the frontend, which debounces a burst of them into a single tree refresh.
//! The watcher itself does not debounce: coalescing is a UI concern, and
//! keeping the raw event stream here leaves that policy to the consumer.

use std::path::Path;

use notify::{RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};

/// The kind of change observed beneath a watched root.
///
/// A raw `notify` event carries a finer-grained kind; this collapses it to the
/// three cases the tree acts on. An event that maps to none of these (an access
/// or an "other" event) is dropped rather than reported.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum ChangeKind {
    /// A path was created.
    Created,
    /// An existing path was modified.
    Modified,
    /// A path was removed.
    Removed,
}

impl ChangeKind {
    /// Collapses a `notify` event kind to a [`ChangeKind`], or `None` when the
    /// event is not a create, modify, or remove.
    fn from_event_kind(kind: notify::EventKind) -> Option<Self> {
        match kind {
            notify::EventKind::Create(_) => Some(Self::Created),
            notify::EventKind::Modify(_) => Some(Self::Modified),
            notify::EventKind::Remove(_) => Some(Self::Removed),
            _ => None,
        }
    }
}

/// A single filesystem change reported to the consumer and, in turn, the
/// frontend.
///
/// `path` is the absolute path of the changed entry, matching the paths a
/// directory listing hands out, so the frontend can locate the affected node.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ChangeEvent {
    /// What kind of change occurred.
    pub kind: ChangeKind,
    /// The absolute path of the changed entry.
    pub path: String,
}

/// A failure while starting or configuring a [`RootWatcher`].
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum WatchError {
    /// The platform watcher backend could not be created.
    #[error("failed to start the filesystem watcher")]
    Start(#[source] notify::Error),

    /// The root could not be watched (for example, it does not exist).
    #[error("failed to watch {path}")]
    Watch {
        /// The root that could not be watched.
        path: String,
        /// The underlying `notify` failure.
        #[source]
        source: notify::Error,
    },
}

/// A recursive watch on one workspace root.
///
/// Holds the live `notify` watcher; dropping it ends the watch. Construct one
/// per root with [`RootWatcher::new`].
#[derive(Debug)]
pub struct RootWatcher {
    // Kept alive for its side effect: dropping it stops the background watch.
    _inner: notify::RecommendedWatcher,
}

impl RootWatcher {
    /// Starts a recursive watch on `root`, calling `on_change` for each change.
    ///
    /// `on_change` runs on the watcher's background thread, so it must be
    /// cheap and thread-safe; a Tauri consumer typically just emits an event.
    /// Events that are not a create, modify, or remove are filtered out before
    /// the closure runs.
    ///
    /// # Errors
    /// Returns [`WatchError::Start`] if the platform watcher cannot be created,
    /// or [`WatchError::Watch`] if `root` cannot be watched.
    pub fn new<F>(root: &Path, on_change: F) -> Result<Self, WatchError>
    where
        F: Fn(ChangeEvent) + Send + 'static,
    {
        let handler = move |result: Result<notify::Event, notify::Error>| {
            let Ok(event) = result else {
                return;
            };
            let Some(kind) = ChangeKind::from_event_kind(event.kind) else {
                return;
            };
            for path in event.paths {
                on_change(ChangeEvent {
                    kind,
                    path: path.to_string_lossy().into_owned(),
                });
            }
        };
        let mut watcher = notify::recommended_watcher(handler).map_err(WatchError::Start)?;
        watcher
            .watch(root, RecursiveMode::Recursive)
            .map_err(|source| WatchError::Watch {
                path: root.display().to_string(),
                source,
            })?;
        Ok(Self { _inner: watcher })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_notify_kinds_to_change_kinds() {
        use notify::event::{CreateKind, ModifyKind, RemoveKind};
        assert_eq!(
            ChangeKind::from_event_kind(notify::EventKind::Create(CreateKind::File)),
            Some(ChangeKind::Created)
        );
        assert_eq!(
            ChangeKind::from_event_kind(notify::EventKind::Modify(ModifyKind::Any)),
            Some(ChangeKind::Modified)
        );
        assert_eq!(
            ChangeKind::from_event_kind(notify::EventKind::Remove(RemoveKind::File)),
            Some(ChangeKind::Removed)
        );
        assert_eq!(
            ChangeKind::from_event_kind(notify::EventKind::Access(notify::event::AccessKind::Any)),
            None
        );
    }

    #[test]
    fn change_event_serializes_kind_lowercase() {
        let json = serde_json::to_string(&ChangeEvent {
            kind: ChangeKind::Created,
            path: "/tmp/x".to_owned(),
        })
        .expect("serialize");
        assert!(json.contains("\"created\""));
    }
}
