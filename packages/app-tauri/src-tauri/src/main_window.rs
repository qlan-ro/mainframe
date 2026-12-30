//! The main window. On a Mac its red button only closes it: the daemon works on, and the Dock icon,
//! a pressed banner or a link brings it back.

use tauri::{AppHandle, Manager};

pub fn bring_forward(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    for step in [window.show(), window.unminimize(), window.set_focus()] {
        if let Err(error) = step {
            tracing::warn!(%error, "could not bring the window forward");
        }
    }
}

#[cfg(target_os = "macos")]
pub fn close_only(window: &tauri::Window, event: &tauri::WindowEvent) {
    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == "main" {
            api.prevent_close();
            close_main_window(window.app_handle().clone());
        }
    }
}

/// Hides the window. One in full screen leaves it first: macOS would keep its empty space.
#[tauri::command]
pub fn close_main_window(app: AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        if window.is_fullscreen().unwrap_or(false) {
            let _ = window.set_fullscreen(false);
            // The change is animated, and hiding during it does nothing.
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
        if let Err(error) = window.hide() {
            tracing::warn!(%error, "could not close the window");
        }
    });
}
