//! Persistence of user workbench settings as an opaque JSON document.
//!
//! The frontend keeps its user preferences (currently the selected theme) as a
//! small JSON object and hands the serialized string to the backend, which
//! stores it verbatim in the application config directory. The backend never
//! inspects or validates the settings' shape: it is opaque frontend state, so a
//! new preference needs no backend change. This mirrors [`crate::layout`], the
//! other opaque-JSON store, deliberately: one persistence pattern, two files.

use std::path::Path;

use vibbi_core::Error;

/// The file name, under the config directory, that holds the serialized settings.
const SETTINGS_FILE_NAME: &str = "settings.json";

/// Writes the serialized `settings` JSON into `config_dir`.
///
/// `config_dir` is created if it does not yet exist. The `settings` string is
/// stored verbatim; it is expected to be a small JSON object but is treated as
/// opaque.
///
/// # Errors
/// Returns [`Error::Io`] if `config_dir` cannot be created or the settings file
/// cannot be written.
pub fn save_settings(config_dir: &Path, settings: &str) -> Result<(), Error> {
    std::fs::create_dir_all(config_dir).map_err(Error::Io)?;
    std::fs::write(config_dir.join(SETTINGS_FILE_NAME), settings).map_err(Error::Io)?;
    Ok(())
}

/// Reads the serialized settings from `config_dir`, if any were saved.
///
/// Returns `Ok(None)` when no settings file exists yet, so a first run - where
/// the frontend falls back to its built-in defaults - is not an error.
///
/// # Errors
/// Returns [`Error::Io`] if the settings file exists but cannot be read.
pub fn load_settings(config_dir: &Path) -> Result<Option<String>, Error> {
    match std::fs::read_to_string(config_dir.join(SETTINGS_FILE_NAME)) {
        Ok(contents) => Ok(Some(contents)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(Error::Io(err)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_returns_none_when_absent() {
        let dir = tempfile::tempdir().expect("create temp dir");
        let loaded = load_settings(dir.path()).expect("load must not error when absent");
        assert_eq!(loaded, None);
    }

    #[test]
    fn round_trips_settings_json() {
        let dir = tempfile::tempdir().expect("create temp dir");
        let settings = r#"{"theme":"light"}"#;

        save_settings(dir.path(), settings).expect("save must succeed");
        let loaded = load_settings(dir.path()).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some(settings));
    }

    #[test]
    fn save_creates_missing_config_dir() {
        let base = tempfile::tempdir().expect("create temp dir");
        let nested = base.path().join("nested").join("config");
        let settings = "{}";

        save_settings(&nested, settings).expect("save must create the directory");
        let loaded = load_settings(&nested).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some(settings));
    }

    #[test]
    fn save_overwrites_previous_settings() {
        let dir = tempfile::tempdir().expect("create temp dir");

        save_settings(dir.path(), r#"{"theme":"dark"}"#).expect("first save");
        save_settings(dir.path(), r#"{"theme":"light"}"#).expect("second save");
        let loaded = load_settings(dir.path()).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some(r#"{"theme":"light"}"#));
    }
}
