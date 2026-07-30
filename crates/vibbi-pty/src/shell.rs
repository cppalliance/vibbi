//! Shell selection for a PTY session.
//!
//! The default shell is resolved from the environment so the session launches
//! whatever the user's platform expects, while remaining fully configurable by
//! the caller. Resolution is a pure function of an environment lookup so it can
//! be tested without touching the real process environment.

/// How a PTY session launches its shell: the program and its arguments.
///
/// Construct one explicitly, or take [`ShellConfig::from_env`] for the
/// platform default. The program and arguments are passed to the pty verbatim.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShellConfig {
    /// The shell executable to launch (an absolute path or a name on `PATH`).
    pub program: String,
    /// The arguments passed to the shell.
    pub args: Vec<String>,
}

impl ShellConfig {
    /// Creates a shell configuration for `program` with no arguments.
    #[must_use]
    pub fn new(program: impl Into<String>) -> Self {
        Self {
            program: program.into(),
            args: Vec::new(),
        }
    }

    /// Sets the arguments passed to the shell.
    #[must_use]
    pub fn with_args<I, S>(mut self, args: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.args = args.into_iter().map(Into::into).collect();
        self.args.shrink_to_fit();
        self
    }

    /// Resolves the platform's default interactive shell from the environment.
    ///
    /// On Windows this is the `ComSpec` variable (normally `cmd.exe`), falling
    /// back to `cmd.exe`. On other platforms it is the `SHELL` variable,
    /// falling back to `/bin/sh`.
    #[must_use]
    pub fn from_env() -> Self {
        Self::new(default_shell_program(|key| std::env::var(key).ok()))
    }
}

impl Default for ShellConfig {
    fn default() -> Self {
        Self::from_env()
    }
}

/// The environment variable naming the default shell on the current platform.
#[cfg(windows)]
const SHELL_ENV_VAR: &str = "ComSpec";
/// The environment variable naming the default shell on the current platform.
#[cfg(not(windows))]
const SHELL_ENV_VAR: &str = "SHELL";

/// The fallback shell program when the environment names none.
#[cfg(windows)]
const FALLBACK_SHELL: &str = "cmd.exe";
/// The fallback shell program when the environment names none.
#[cfg(not(windows))]
const FALLBACK_SHELL: &str = "/bin/sh";

/// Resolves the default shell program from `lookup`, an environment reader.
///
/// Returns the platform's shell environment variable when `lookup` yields a
/// non-empty value, otherwise the platform fallback. Kept pure (the lookup is
/// injected) so shell selection is deterministically testable.
pub fn default_shell_program<F>(lookup: F) -> String
where
    F: Fn(&str) -> Option<String>,
{
    match lookup(SHELL_ENV_VAR) {
        Some(value) if !value.trim().is_empty() => value,
        _ => FALLBACK_SHELL.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn env_value_is_used_when_present() {
        let shell = default_shell_program(|_| Some("/usr/bin/fish".to_owned()));
        assert_eq!(shell, "/usr/bin/fish");
    }

    #[test]
    fn blank_env_value_falls_back_to_platform_default() {
        let shell = default_shell_program(|_| Some("   ".to_owned()));
        assert_eq!(shell, FALLBACK_SHELL);
    }

    #[test]
    fn missing_env_value_falls_back_to_platform_default() {
        let shell = default_shell_program(|_| None);
        assert_eq!(shell, FALLBACK_SHELL);
    }

    #[test]
    fn with_args_records_the_arguments() {
        let config = ShellConfig::new("cmd.exe").with_args(["/C", "echo hi"]);
        assert_eq!(config.program, "cmd.exe");
        assert_eq!(config.args, vec!["/C".to_owned(), "echo hi".to_owned()]);
    }
}
