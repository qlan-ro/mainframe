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

#[cfg(target_os = "macos")]
mod frames;

#[cfg(target_os = "macos")]
pub(super) fn allow_embedded_frames(window: &tauri::WebviewWindow) {
    window
        .with_webview(|webview| {
            // Tauri supplies the main window's WKWebView on the main thread.
            frames::install(unsafe { &*webview.inner().cast() });
        })
        .expect("cannot install the main window navigation delegate");
}

// WebKitGTK identifies the target frame on the response, not the navigation action.
#[cfg(target_os = "linux")]
pub(super) fn guard_main_response(window: &tauri::WebviewWindow, dev: Option<tauri::Url>) {
    use webkit2gtk::{
        glib::prelude::Cast, PolicyDecisionExt, ResponsePolicyDecision, ResponsePolicyDecisionExt,
        URIResponseExt, WebViewExt,
    };

    window
        .with_webview(move |webview| {
            webview
                .inner()
                .connect_decide_policy(move |_, decision, _| {
                    let Some(response) = decision.downcast_ref::<ResponsePolicyDecision>() else {
                        return false;
                    };
                    if !response.is_main_frame_main_resource() {
                        return false;
                    }
                    let url = response
                        .response()
                        .and_then(|r| r.uri())
                        .and_then(|u| u.parse().ok());
                    if url
                        .as_ref()
                        .is_some_and(|url| allow_navigation(dev.as_ref(), url))
                    {
                        return false;
                    }
                    decision.ignore();
                    true
                });
        })
        .expect("cannot install the main window navigation guard");
}

pub(super) fn allow_navigation(dev: Option<&tauri::Url>, url: &tauri::Url) -> bool {
    if let Some(server) = dev {
        return url.scheme() == server.scheme() && url.origin() == server.origin();
    }
    let (scheme, host) = if cfg!(windows) {
        ("http", "tauri.localhost")
    } else {
        ("tauri", "localhost")
    };
    url.scheme() == scheme && url.host_str() == Some(host) && url.port().is_none()
}

#[cfg(test)]
mod navigation_tests {
    use super::allow_navigation;

    #[test]
    fn navigation_stays_on_the_configured_dev_server() {
        let server = "http://localhost:5312".parse().unwrap();
        for (url, allowed) in [
            ("http://localhost:5312/index.html#chat", true),
            ("http://localhost:5313/", false),
            ("https://localhost:5312/", false),
            ("https://example.test/", false),
            ("tauri://localhost/", false),
        ] {
            assert_eq!(
                allow_navigation(Some(&server), &url.parse().unwrap()),
                allowed,
                "{url}"
            );
        }
    }

    #[test]
    fn navigation_stays_on_the_packaged_app() {
        for (url, allowed) in [
            ("tauri://localhost/index.html", !cfg!(windows)),
            ("http://tauri.localhost/", cfg!(windows)),
            ("https://example.test/", false),
            ("tauri://localhost.example.test/", false),
            ("http://localhost:5174/", false),
            ("tauri://localhost:9876/", false),
        ] {
            assert_eq!(
                allow_navigation(None, &url.parse().unwrap()),
                allowed,
                "{url}"
            );
        }
    }
}
