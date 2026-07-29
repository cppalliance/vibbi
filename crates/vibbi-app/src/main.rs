//! The vibbi Tauri application binary.
//!
//! Boots the `WebView2` window and exposes the initial typed command surface. The
//! command layer stays thin: it delegates to the `vibbi-*` crates and maps their
//! typed errors to strings at the IPC boundary so no panic crosses into the
//! frontend.

// On Windows, prevent a console window from opening alongside the app in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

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
        .invoke_handler(tauri::generate_handler![app_version])
        .run(tauri::generate_context!())
}
