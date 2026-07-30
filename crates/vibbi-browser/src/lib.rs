//! Pure logic for vibbi's embedded browser panel.
//!
//! This crate holds the parts of the browser that need no GUI and no Tauri
//! runtime, so they compile fast and are covered by ordinary unit tests: the
//! address-bar [`resolve_address`](address::resolve_address) normalizer, the
//! [`History`](history::History) navigation-state reducer, the [`NavState`]
//! wire type the backend emits to the frontend to keep the URL bar in sync, and
//! the [`cdp`] module that builds Chrome `DevTools` Protocol messages and parses
//! their replies for the browser control API.
//!
//! The GUI-bound work - creating the native child webview, positioning it over
//! the panel, driving navigation, and the `unsafe` COM call that runs a CDP
//! method against the live webview - lives in the Tauri binary, which calls
//! into this crate for every decision that does not require the webview itself.

mod address;
pub mod cdp;
mod history;

pub use crate::address::{
    resolve_address, resolve_address_with, AddressKind, ResolvedAddress, DEFAULT_SEARCH_BASE,
};
pub use crate::history::History;

use serde::{Deserialize, Serialize};

/// A snapshot of an embedded browser's navigation state.
///
/// Emitted to the frontend after every navigation so the URL bar, the
/// back/forward buttons, the loading indicator, and the tab title stay in step
/// with the page the native webview is showing. `panel_id` routes the snapshot
/// to the panel that owns the webview it describes.
///
/// Fields are serialized in `camelCase` so the frontend consumes them directly
/// without a normalization step.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NavState {
    /// The panel that owns the described webview.
    pub panel_id: String,
    /// The URL the webview is currently showing.
    pub url: String,
    /// The document title, or an empty string until a page finishes loading.
    pub title: String,
    /// Whether a navigation is in progress.
    pub loading: bool,
    /// Whether the tracked history has an entry before the current one.
    pub can_go_back: bool,
    /// Whether the tracked history has an entry after the current one.
    pub can_go_forward: bool,
}

impl NavState {
    /// Returns a snapshot for `panel_id` positioned at `url` with no history,
    /// not loading, and an empty title.
    #[must_use]
    pub fn initial(panel_id: impl Into<String>, url: impl Into<String>) -> Self {
        Self {
            panel_id: panel_id.into(),
            url: url.into(),
            title: String::new(),
            loading: false,
            can_go_back: false,
            can_go_forward: false,
        }
    }
}
