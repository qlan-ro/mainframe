//! The approval window. It shows one bundled page, keeps no storage in common
//! with the main window and opens nothing else.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::failure::Failure;

pub const LABEL: &str = "credential-approval";
const PAGE: &str = "approval.html";
const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
                   font-src 'self'; img-src 'self'; connect-src ipc: http://ipc.localhost; \
                   base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

fn failed(error: tauri::Error) -> Failure {
    tracing::error!(%error, "could not open the approval window");
    Failure::Window
}

pub fn focus(app: &AppHandle) -> Result<(), Failure> {
    let window = app.get_webview_window(LABEL).ok_or(Failure::Window)?;
    window.show().map_err(failed)?;
    window.set_focus().map_err(failed)
}

/// The app's own page and nothing else, bundled or from the dev server.
fn is_own_page(url: &tauri::Url) -> bool {
    matches!(url.host_str(), Some("localhost" | "tauri.localhost"))
        && url.path().strip_prefix('/') == Some(PAGE)
}

pub fn show(app: &AppHandle) -> Result<(), Failure> {
    if let Some(window) = app.get_webview_window(LABEL) {
        // It still shows how the last request ended.
        window.reload().map_err(failed)?;
        return focus(app);
    }
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App(PAGE.into()))
        .title("Mainframe")
        .inner_size(510.0, 560.0)
        .min_inner_size(440.0, 320.0)
        .maximizable(false)
        .minimizable(false)
        .center()
        .focused(true)
        .incognito(true)
        .devtools(false)
        .disable_drag_drop_handler()
        .on_navigation(is_own_page)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_web_resource_request(|_, response| {
            response.headers_mut().insert(
                tauri::http::header::CONTENT_SECURITY_POLICY,
                tauri::http::HeaderValue::from_static(CSP),
            );
        })
        .build()
        .map(|_| ())
        .map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_apps_own_page_loads() {
        for (url, own) in [
            ("tauri://localhost/approval.html", true),
            ("http://tauri.localhost/approval.html", true),
            ("http://localhost:5174/approval.html", true),
            ("tauri://localhost/index.html", false),
            ("https://example.com/approval.html", false),
            ("https://localhost.example.com/approval.html", false),
        ] {
            assert_eq!(is_own_page(&url.parse().unwrap()), own, "{url}");
        }
    }
}
