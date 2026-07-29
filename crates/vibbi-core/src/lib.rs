//! Shared domain types, settings, and error handling for the vibbi editor substrate.
//!
//! This crate holds the vocabulary types every other `vibbi-*` crate and the
//! Tauri binary depend on. Types that cross the IPC boundary derive
//! [`serde`](serde) and [`specta::Type`] so TypeScript bindings can be generated.

mod error;

pub use crate::error::Error;

use serde::{Deserialize, Serialize};

/// Application identity reported across the IPC boundary to the frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AppInfo {
    /// The product name.
    pub name: String,
    /// The semantic version of the running build.
    pub version: String,
}

impl AppInfo {
    /// Returns the application identity for the running build.
    #[must_use]
    pub fn current() -> Self {
        Self {
            name: "vibbi".to_owned(),
            version: app_version().to_owned(),
        }
    }
}

/// Returns the version of the `vibbi-core` crate, taken from its Cargo manifest.
#[must_use]
pub fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_version_matches_manifest() {
        assert_eq!(app_version(), env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn current_app_info_is_named_vibbi() {
        let info = AppInfo::current();
        assert_eq!(info.name, "vibbi");
        assert_eq!(info.version, app_version());
    }
}
