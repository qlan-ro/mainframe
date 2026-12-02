//! What the isolated `html_render` renderer allows (todo #437), as plain data
//! and pure decisions, so the rules are unit-tested apart from the webview.
//!
//! The renderer serves exactly one document from its own scheme, under a
//! Content Security Policy header that the page cannot remove and that
//! sandboxes it to an opaque origin. Its navigation handler lets that one
//! load through and refuses everything after it. Its new-window handler
//! refuses every popup. Every count here is something the isolation probe
//! reports back to the UI, which keeps previews off unless they are right.

use std::borrow::Cow;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::http;

/// The scheme the renderer serves its document from. No other code registers it.
pub const SCHEME: &str = "mfpreview";

/// The one URL a renderer may load. wry maps `<scheme>://localhost/` to the
/// scheme handler on macOS.
pub const DOCUMENT_URL: &str = "mfpreview://localhost/";

/// The document's policy, sent as a response header so nothing in the page
/// can relax it. `sandbox allow-scripts` gives the page an opaque origin (no
/// storage, cookies or same-origin access) and no popups, forms, modals,
/// downloads or top navigation; the fetch directives stop every request and
/// nested load. Matches the UI's `PREVIEW_CSP` plus the sandbox, which only a
/// header can carry.
pub const DOCUMENT_CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; \
style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; \
connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; \
object-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'; \
sandbox allow-scripts";

/// How the renderer's webview is configured. `native_macos.rs` builds the
/// webview from these values and nothing else; the tests pin them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RendererConfig {
    /// A native IPC handler (wry's `with_ipc_handler`). Never: without one,
    /// wry registers no `webkit.messageHandlers.ipc` and no `window.ipc`.
    pub ipc_handler: bool,
    /// Scripts injected ahead of the page. None: no Tauri globals, no flags.
    pub initialization_scripts: usize,
    /// Schemes registered on the webview besides `SCHEME`. None: no `tauri:`,
    /// `ipc:` or `asset:` protocol, so nothing in the app's bundle is reachable.
    pub extra_schemes: usize,
    /// A non-persistent data store, shared with nothing.
    pub incognito: bool,
    pub devtools: bool,
    pub clipboard: bool,
    pub autoplay: bool,
    /// A download handler. Without one, wry cancels every download.
    pub downloads: bool,
}

pub const RENDERER_CONFIG: RendererConfig = RendererConfig {
    ipc_handler: false,
    initialization_scripts: 0,
    extra_schemes: 0,
    incognito: true,
    devtools: false,
    clipboard: false,
    autoplay: false,
    downloads: false,
};

/// Ids name renderers in the UI's calls. Short and plain, so nothing odd ends up in a map key or a log.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// What the renderer's handlers saw. Shared between the handlers (which may
/// run on any thread) and the probe.
#[derive(Default)]
pub struct Observations {
    document_served: AtomicBool,
    navigations_allowed: AtomicU32,
    navigations_blocked: AtomicU32,
    new_windows_blocked: AtomicU32,
    extra_requests: AtomicU32,
}

impl Observations {
    /// The navigation handler's answer: the first load of `DOCUMENT_URL`, and nothing else ever.
    pub fn decide_navigation(&self, url: &str) -> bool {
        let first = url == DOCUMENT_URL
            && self
                .navigations_allowed
                .compare_exchange(0, 1, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok();
        if !first {
            self.navigations_blocked.fetch_add(1, Ordering::SeqCst);
        }
        first
    }

    /// The new-window handler's answer: always no.
    pub fn decide_new_window(&self) -> bool {
        self.new_windows_blocked.fetch_add(1, Ordering::SeqCst);
        false
    }

    /// Which body a scheme request gets: the document once, then nothing.
    fn take_document(&self, path: &str) -> bool {
        let first = path == "/"
            && self
                .document_served
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok();
        if !first {
            self.extra_requests.fetch_add(1, Ordering::SeqCst);
        }
        first
    }

    pub fn snapshot(&self) -> HostObservations {
        HostObservations {
            navigations_allowed: self.navigations_allowed.load(Ordering::SeqCst),
            navigations_blocked: self.navigations_blocked.load(Ordering::SeqCst),
            new_windows_blocked: self.new_windows_blocked.load(Ordering::SeqCst),
            extra_requests: self.extra_requests.load(Ordering::SeqCst),
        }
    }
}

/// The host's side of the probe, sent to the UI with the page's own report.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostObservations {
    /// Loads the navigation handler let through. Exactly one: the document.
    pub navigations_allowed: u32,
    /// Loads it refused. The probe tries to navigate itself, so at least one.
    pub navigations_blocked: u32,
    pub new_windows_blocked: u32,
    /// Scheme requests beyond the document's first load. None.
    pub extra_requests: u32,
}

/// Serves one renderer's scheme: its document, with `DOCUMENT_CSP`, exactly once.
pub struct DocumentResponder {
    document: Mutex<Option<String>>,
}

impl DocumentResponder {
    pub fn new(document: String) -> Self {
        Self {
            document: Mutex::new(Some(document)),
        }
    }

    pub fn respond(
        &self,
        path: &str,
        observations: &Observations,
    ) -> http::Response<Cow<'static, [u8]>> {
        let body = if observations.take_document(path) {
            self.document
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take()
        } else {
            None
        };
        let builder = http::Response::builder()
            .header(http::header::CONTENT_SECURITY_POLICY, DOCUMENT_CSP)
            .header(http::header::REFERRER_POLICY, "no-referrer")
            .header(http::header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(http::header::CACHE_CONTROL, "no-store");
        let response = match body {
            Some(html) => builder
                .status(http::StatusCode::OK)
                .header(http::header::CONTENT_TYPE, "text/html; charset=utf-8")
                .body(Cow::Owned(html.into_bytes())),
            None => builder
                .status(http::StatusCode::NOT_FOUND)
                .header(http::header::CONTENT_TYPE, "text/plain")
                .body(Cow::Borrowed(&b""[..])),
        };
        response.unwrap_or_else(|_| http::Response::new(Cow::Borrowed(&b""[..])))
    }
}

/// Where a renderer sits, in window-logical pixels: the page's full `frame`,
/// and the `clip` it may show through (the part of the transcript in view).
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
pub struct Placement {
    pub frame: Rect,
    pub clip: Rect,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    fn is_finite(&self) -> bool {
        [self.x, self.y, self.w, self.h]
            .iter()
            .all(|v| v.is_finite())
    }
}

/// Native frames for a placement, in a parent whose y axis points down: the
/// clip view's frame in the window, and the page's frame inside the clip view.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NativeFrames {
    pub clip: Rect,
    pub page_in_clip: Rect,
}

/// Lays out a placement. `None` when there is nothing to show (an empty or
/// invalid clip, or a page with no size): the caller hides the renderer.
pub fn layout(placement: &Placement) -> Option<NativeFrames> {
    let Placement { frame, clip } = placement;
    if !frame.is_finite() || !clip.is_finite() || frame.w <= 0.0 || frame.h <= 0.0 {
        return None;
    }
    let left = clip.x.max(frame.x);
    let top = clip.y.max(frame.y);
    let right = (clip.x + clip.w).min(frame.x + frame.w);
    let bottom = (clip.y + clip.h).min(frame.y + frame.h);
    if right <= left || bottom <= top {
        return None;
    }
    let shown = Rect {
        x: left,
        y: top,
        w: right - left,
        h: bottom - top,
    };
    Some(NativeFrames {
        clip: shown,
        page_in_clip: Rect {
            x: frame.x - shown.x,
            y: frame.y - shown.y,
            w: frame.w,
            h: frame.h,
        },
    })
}

#[cfg(test)]
#[path = "policy_tests.rs"]
mod tests;
