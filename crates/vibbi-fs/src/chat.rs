//! Persistence of the chat panel's selected model.
//!
//! The chat panel remembers which model to use across runs. Only the model
//! name is stored; the Anthropic API key is never persisted, since it is
//! resolved from the environment at call time and must not touch disk. The
//! model is kept in its own small file under the config directory, mirroring
//! [`crate::layout`] and [`crate::settings`]: one persistence pattern, one file
//! per concern.

use std::path::Path;

use vibbi_core::Error;

/// The file name, under the config directory, that holds the selected model.
const CHAT_MODEL_FILE_NAME: &str = "chat-model";

/// Writes the selected `model` name into `config_dir`.
///
/// `config_dir` is created if it does not yet exist. Only the model name is
/// stored; the API key is never written to disk.
///
/// # Errors
/// Returns [`Error::Io`] if `config_dir` cannot be created or the model file
/// cannot be written.
pub fn save_model(config_dir: &Path, model: &str) -> Result<(), Error> {
    std::fs::create_dir_all(config_dir).map_err(Error::Io)?;
    std::fs::write(config_dir.join(CHAT_MODEL_FILE_NAME), model).map_err(Error::Io)?;
    Ok(())
}

/// Reads the persisted model name from `config_dir`, if one was saved.
///
/// Returns `Ok(None)` when no model file exists yet, so a first run - where the
/// caller falls back to its built-in default - is not an error.
///
/// # Errors
/// Returns [`Error::Io`] if the model file exists but cannot be read.
pub fn load_model(config_dir: &Path) -> Result<Option<String>, Error> {
    match std::fs::read_to_string(config_dir.join(CHAT_MODEL_FILE_NAME)) {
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
        let loaded = load_model(dir.path()).expect("load must not error when absent");
        assert_eq!(loaded, None);
    }

    #[test]
    fn round_trips_the_model_name() {
        let dir = tempfile::tempdir().expect("create temp dir");

        save_model(dir.path(), "claude-opus-4-6").expect("save must succeed");
        let loaded = load_model(dir.path()).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some("claude-opus-4-6"));
    }

    #[test]
    fn save_creates_missing_config_dir() {
        let base = tempfile::tempdir().expect("create temp dir");
        let nested = base.path().join("nested").join("config");

        save_model(&nested, "claude-sonnet-4-5").expect("save must create the directory");
        let loaded = load_model(&nested).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some("claude-sonnet-4-5"));
    }

    #[test]
    fn save_overwrites_the_previous_model() {
        let dir = tempfile::tempdir().expect("create temp dir");

        save_model(dir.path(), "claude-opus-4-6").expect("first save");
        save_model(dir.path(), "claude-sonnet-4-5").expect("second save");
        let loaded = load_model(dir.path()).expect("load must succeed");

        assert_eq!(loaded.as_deref(), Some("claude-sonnet-4-5"));
    }
}
