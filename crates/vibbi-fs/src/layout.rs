//! Persistence of the editor shell layout as an opaque JSON document.
//!
//! The frontend serializes its Dockview layout with `DockviewApi.toJSON()` and
//! hands the resulting JSON string to the backend, which stores it verbatim in
//! the application config directory. The backend never inspects or validates
//! the layout's shape: it is opaque frontend state, so a change to the Dockview
//! schema needs no backend change.

use std::path::Path;

use vibbi_core::Error;

/// The file name, under the config directory, that holds the serialized layout.
const LAYOUT_FILE_NAME: &str = "layout.json";

/// Writes the serialized Dockview `layout` into `config_dir`.
///
/// `config_dir` is created if it does not yet exist. The `layout` string is
/// stored verbatim; it is expected to be the output of `DockviewApi.toJSON()`
/// but is treated as opaque.
///
/// # Errors
/// Returns [`Error::Io`] if `config_dir` cannot be created or the layout file
/// cannot be written.
pub fn save_layout(config_dir: &Path, layout: &str) -> Result<(), Error> {
    std::fs::create_dir_all(config_dir).map_err(Error::Io)?;
    std::fs::write(config_dir.join(LAYOUT_FILE_NAME), layout).map_err(Error::Io)?;
    Ok(())
}

/// Reads the serialized Dockview layout from `config_dir`, if one was saved.
///
/// Returns `Ok(None)` when no layout file exists yet, so a first run - where the
/// frontend falls back to its built-in default layout - is not an error.
///
/// # Errors
/// Returns [`Error::Io`] if the layout file exists but cannot be read.
pub fn load_layout(config_dir: &Path) -> Result<Option<String>, Error> {
    match std::fs::read_to_string(config_dir.join(LAYOUT_FILE_NAME)) {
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
        let loaded = load_layout(dir.path()).expect("load must not error when absent");
        assert_eq!(loaded, None);
    }

    #[test]
    fn round_trips_layout_json() {
        let dir = tempfile::tempdir().expect("create temp dir");
        let layout = r#"{"grid":{"root":{"type":"branch"}},"panels":{"editor-1":{}}}"#;

        save_layout(dir.path(), layout).expect("save must succeed");
        let loaded = load_layout(dir.path()).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some(layout));
    }

    #[test]
    fn save_creates_missing_config_dir() {
        let base = tempfile::tempdir().expect("create temp dir");
        let nested = base.path().join("nested").join("config");
        let layout = "{}";

        save_layout(&nested, layout).expect("save must create the directory");
        let loaded = load_layout(&nested).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some(layout));
    }

    #[test]
    fn save_overwrites_previous_layout() {
        let dir = tempfile::tempdir().expect("create temp dir");

        save_layout(dir.path(), "{\"v\":1}").expect("first save");
        save_layout(dir.path(), "{\"v\":2}").expect("second save");
        let loaded = load_layout(dir.path()).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some("{\"v\":2}"));
    }
}
