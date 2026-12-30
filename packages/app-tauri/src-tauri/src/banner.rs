//! Banners of the system about sessions. None shows while the main window is in front.

use serde_json::Value;
use tauri::{AppHandle, Manager};

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::listen;

/// `opens` comes back as the `banner` arrival when the banner is pressed. Only macOS tells about a press.
/// The answer is whether Mainframe left it to the system to show, so false while the window is in front.
#[tauri::command]
pub fn show_banner(app: AppHandle, title: String, body: String, opens: Option<Value>) -> bool {
    if in_front(&app) {
        return false;
    }
    #[cfg(target_os = "macos")]
    macos::show(title, body, opens);
    #[cfg(not(target_os = "macos"))]
    {
        use tauri_plugin_notification::NotificationExt;
        let _ = opens;
        let banner = app.notification().builder().title(title).body(body);
        if let Err(error) = banner.show() {
            tracing::warn!(%error, "could not show a banner");
            return false;
        }
    }
    true
}

/// A page in a preview tab can have the focus instead of the main one, so on a Mac the whole app counts.
fn in_front(app: &AppHandle) -> bool {
    let Some(window) = app.get_webview_window("main") else {
        return false;
    };
    #[cfg(target_os = "macos")]
    let active = objc2::MainThreadMarker::new()
        .is_some_and(|main| objc2_app_kit::NSApplication::sharedApplication(main).isActive());
    #[cfg(not(target_os = "macos"))]
    let active = window.is_focused().unwrap_or(false);
    active && window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
}
