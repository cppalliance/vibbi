//! Shell profiles: the named shells a new terminal can launch.
//!
//! A profile pairs a stable id and a display label with the [`ShellConfig`] that
//! starts it - VS Code's "terminal profiles". [`available_profiles`] detects the
//! shells installed on the current system, and [`shell_for_profile`] maps a
//! chosen profile id back to its [`ShellConfig`], falling back to the platform
//! default for `None` or an unknown id.
//!
//! Detection is split from selection: the selection logic is a pure function of
//! an injected probe, so which profiles a given set of installed shells yields is
//! tested without touching the real filesystem.

#[cfg(windows)]
use std::path::Path;

use crate::shell::ShellConfig;

/// A launchable shell profile: a stable id, a human label, and the shell
/// configuration that starts it.
///
/// The `id` is stable across releases - it is what the frontend persists and
/// sends back to launch a profile - while the `label` is for display only. Marked
/// `#[non_exhaustive]` so a later milestone can add a field (an icon, a working
/// directory) without a breaking change.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub struct ShellProfile {
    /// The stable identifier, e.g. `"pwsh"` or `"cmd"`.
    pub id: String,
    /// The display label, e.g. `"PowerShell 7"`.
    pub label: String,
    /// The program and arguments that launch this profile.
    pub config: ShellConfig,
}

/// A candidate profile in the fixed catalog: the static description probed to
/// decide whether the shell is installed on this system.
struct ProfileSpec {
    /// The stable identifier surfaced as [`ShellProfile::id`].
    id: &'static str,
    /// The display label surfaced as [`ShellProfile::label`].
    label: &'static str,
    /// The executable name, probed on `PATH` and used as the spawn program when
    /// no well-known absolute location resolves first.
    program: &'static str,
    /// Extra well-known absolute locations (with `%VAR%` tokens) to check before
    /// falling back to a `PATH` lookup.
    locations: &'static [&'static str],
    /// The arguments passed to the shell.
    args: &'static [&'static str],
}

/// Builds the available profiles from `catalog`, keeping only those `probe`
/// reports as installed, in catalog order.
///
/// `probe` receives each catalog entry and returns the resolved spawn program
/// (an absolute path or a bare executable name) when that shell is available, or
/// `None` when it is not. The probe is injected so selection is a pure,
/// deterministically testable function of the catalog and the probe result.
fn select_profiles<F>(catalog: &[ProfileSpec], probe: F) -> Vec<ShellProfile>
where
    F: Fn(&ProfileSpec) -> Option<String>,
{
    catalog
        .iter()
        .filter_map(|spec| {
            probe(spec).map(|program| ShellProfile {
                id: spec.id.to_owned(),
                label: spec.label.to_owned(),
                config: ShellConfig::new(program).with_args(spec.args.iter().copied()),
            })
        })
        .collect()
}

/// The fixed catalog of Windows shell profiles, in display order.
#[cfg(windows)]
const WINDOWS_PROFILES: &[ProfileSpec] = &[
    ProfileSpec {
        id: "pwsh",
        label: "PowerShell 7",
        program: "pwsh.exe",
        locations: &[
            r"%ProgramFiles%\PowerShell\7\pwsh.exe",
            r"%ProgramFiles(x86)%\PowerShell\7\pwsh.exe",
        ],
        args: &[],
    },
    ProfileSpec {
        id: "windows-powershell",
        label: "Windows PowerShell",
        program: "powershell.exe",
        locations: &[r"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"],
        args: &[],
    },
    ProfileSpec {
        id: "cmd",
        label: "Command Prompt",
        program: "cmd.exe",
        locations: &[r"%SystemRoot%\System32\cmd.exe"],
        args: &[],
    },
    ProfileSpec {
        id: "git-bash",
        label: "Git Bash",
        program: "bash.exe",
        locations: &[
            r"%ProgramFiles%\Git\bin\bash.exe",
            r"%ProgramFiles(x86)%\Git\bin\bash.exe",
            r"%LocalAppData%\Programs\Git\bin\bash.exe",
        ],
        args: &["--login", "-i"],
    },
    ProfileSpec {
        id: "wsl",
        label: "WSL",
        program: "wsl.exe",
        locations: &[r"%SystemRoot%\System32\wsl.exe"],
        args: &[],
    },
];

/// Returns the shell profiles available on this system, in display order.
///
/// On Windows this probes well-known locations and `PATH` for each catalogued
/// shell (PowerShell 7, Windows PowerShell, Command Prompt, Git Bash, WSL) and
/// includes only those found. On other platforms it returns a single profile for
/// the environment's default shell, so callers always have at least the default
/// and profile detection never hard-fails off Windows.
#[must_use]
pub fn available_profiles() -> Vec<ShellProfile> {
    #[cfg(windows)]
    {
        select_profiles(WINDOWS_PROFILES, probe_windows_spec)
    }
    #[cfg(not(windows))]
    {
        vec![default_profile()]
    }
}

/// Returns the [`ShellConfig`] for the profile identified by `id`.
///
/// `None`, or an `id` that matches no available profile, yields the platform
/// default shell, so an unknown or stale id degrades to the default rather than
/// failing.
#[must_use]
pub fn shell_for_profile(id: Option<&str>) -> ShellConfig {
    match id {
        Some(id) => available_profiles()
            .into_iter()
            .find(|profile| profile.id == id)
            .map_or_else(ShellConfig::default, |profile| profile.config),
        None => ShellConfig::default(),
    }
}

/// The default profile off Windows: the environment's shell under a stable id.
#[cfg(not(windows))]
fn default_profile() -> ShellProfile {
    ShellProfile {
        id: "default".to_owned(),
        label: "Default Shell".to_owned(),
        config: ShellConfig::default(),
    }
}

/// Probes `spec` on Windows: prefers a resolvable well-known absolute location,
/// then falls back to a bare `PATH` lookup of the program name.
#[cfg(windows)]
fn probe_windows_spec(spec: &ProfileSpec) -> Option<String> {
    for location in spec.locations {
        if let Some(path) = expand_env_vars(location) {
            if Path::new(&path).is_file() {
                return Some(path);
            }
        }
    }
    if found_on_path(spec.program) {
        return Some(spec.program.to_owned());
    }
    None
}

/// Expands `%VAR%` tokens in `input` from the process environment.
///
/// Returns `None` when a referenced variable is unset, so a well-known location
/// that depends on a missing variable is simply skipped rather than probed as a
/// literal path.
#[cfg(windows)]
fn expand_env_vars(input: &str) -> Option<String> {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let end = after.find('%')?;
        let value = std::env::var(&after[..end]).ok()?;
        out.push_str(&value);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

/// Reports whether `program` resolves to a file on any `PATH` directory.
///
/// The catalog names carry their `.exe` suffix, so a direct join is enough and
/// `PATHEXT` resolution is unnecessary.
#[cfg(windows)]
fn found_on_path(program: &str) -> bool {
    let Some(path) = std::env::var_os("PATH") else {
        return false;
    };
    std::env::split_paths(&path).any(|dir| dir.join(program).is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A platform-independent catalog for exercising the pure selection logic.
    const TEST_CATALOG: &[ProfileSpec] = &[
        ProfileSpec {
            id: "a",
            label: "Alpha",
            program: "a.exe",
            locations: &[],
            args: &[],
        },
        ProfileSpec {
            id: "b",
            label: "Beta",
            program: "b.exe",
            locations: &[],
            args: &["--login", "-i"],
        },
        ProfileSpec {
            id: "c",
            label: "Gamma",
            program: "c.exe",
            locations: &[],
            args: &[],
        },
    ];

    #[test]
    fn select_keeps_only_found_specs_in_catalog_order() {
        // Probe reports every shell except "b" as installed.
        let profiles = select_profiles(TEST_CATALOG, |spec| {
            (spec.id != "b").then(|| format!("/bin/{}", spec.program))
        });
        let ids: Vec<&str> = profiles.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, ["a", "c"]);
    }

    #[test]
    fn select_maps_probe_program_and_args_into_the_config() {
        let profiles =
            select_profiles(TEST_CATALOG, |spec| Some(format!("/opt/{}", spec.program)));
        let beta = profiles.iter().find(|p| p.id == "b").expect("beta present");
        assert_eq!(beta.label, "Beta");
        assert_eq!(beta.config.program, "/opt/b.exe");
        assert_eq!(
            beta.config.args,
            vec!["--login".to_owned(), "-i".to_owned()]
        );
    }

    #[test]
    fn a_probe_that_finds_nothing_yields_no_profiles() {
        let profiles = select_profiles(TEST_CATALOG, |_| None);
        assert!(profiles.is_empty());
    }

    #[test]
    fn available_profiles_is_never_empty() {
        // Windows always finds at least Command Prompt; other platforms return
        // the single default profile. Either way callers get a usable list.
        assert!(!available_profiles().is_empty());
    }
}
