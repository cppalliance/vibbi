//! The vibbi Tauri application binary.
//!
//! Boots the `WebView2` window and exposes the initial typed command surface. The
//! command layer stays thin: it delegates to the `vibbi-*` crates and maps their
//! typed errors to strings at the IPC boundary so no panic crosses into the
//! frontend.

// On Windows, prevent a console window from opening alongside the app in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{AppHandle, Manager};
use vibbi_core::AppInfo;

/// Returns the application identity (name and version) to the frontend.
///
/// # Errors
/// Currently infallible, but returns `Result<_, String>` so the IPC contract
/// stays stable as real failure modes are introduced in later milestones.
#[tauri::command]
#[expect(
    clippy::unnecessary_wraps,
    reason = "IPC commands return Result by contract; failure modes arrive in later milestones"
)]
fn app_version() -> Result<AppInfo, String> {
    Ok(AppInfo::current())
}

/// Persists the serialized Dockview `layout` to the application config directory.
///
/// The layout is the frontend's `DockviewApi.toJSON()` output as a JSON string,
/// stored verbatim. The typed [`vibbi_core::Error`] is mapped to a string at the
/// IPC boundary so no panic and no non-serializable value crosses to the frontend.
///
/// # Errors
/// Returns a message if the config directory cannot be resolved or the layout
/// cannot be written.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle and deserialized arguments by value"
)]
fn save_layout(app: AppHandle, layout: String) -> Result<(), String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::layout::save_layout(&config_dir, &layout).map_err(|e| e.to_string())
}

/// Loads the persisted Dockview layout from the application config directory.
///
/// Returns `Ok(None)` when nothing has been saved yet, letting the frontend fall
/// back to its built-in default layout.
///
/// # Errors
/// Returns a message if the config directory cannot be resolved or an existing
/// layout file cannot be read.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri command handlers receive AppHandle by value"
)]
fn load_layout(app: AppHandle) -> Result<Option<String>, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vibbi_fs::layout::load_layout(&config_dir).map_err(|e| e.to_string())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("fatal: failed to launch vibbi: {error}");
        std::process::exit(1);
    }
}

/// Builds and runs the Tauri application.
///
/// # Errors
/// Returns any error raised while constructing the Tauri context or running the
/// event loop.
fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_version,
            save_layout,
            load_layout
        ])
        .run(tauri::generate_context!())
}
