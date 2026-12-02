//! The isolated renderer's webviews on macOS (todo #437).
//!
//! Each renderer is a raw wry `WebView`, not a Tauri webview. tauri-runtime-wry
//! attaches Tauri's IPC handler, initialization scripts and `tauri:`/`ipc:`
//! protocols to every webview Tauri creates, child webviews included, so a
//! Tauri webview can never be free of them. A wry webview built here gets only
//! what `RENDERER_CONFIG` lists: no IPC handler (so no
//! `webkit.messageHandlers.ipc` and no `window.ipc`), no scripts, a private
//! non-persistent data store, one scheme serving one document, and handlers
//! that refuse every navigation after that document and every new window.
//!
//! The page sits inside a clip view so the transcript can scroll it partly out
//! of view without resizing it. wry's own `set_bounds` assumes the window's
//! content view is the parent, so frames are set here instead.
//!
//! Everything in this file runs on the main thread: wry webviews are not `Send`.

use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::Arc;

use objc2::rc::Retained;
use objc2::{sel, MainThreadMarker};
use objc2_app_kit::NSView;
use objc2_foundation::{NSObjectProtocol, NSPoint, NSRect, NSSize};
use wry::{NewWindowResponse, PageLoadEvent, WebView, WebViewBuilder, WebViewExtMacOS};

use super::policy::{
    layout, DocumentResponder, Observations, Placement, Rect, DOCUMENT_URL, RENDERER_CONFIG, SCHEME,
};

struct Renderer {
    /// Dropped before `clip` leaves the window: wry removes it from its superview on drop.
    webview: WebView,
    clip: Retained<NSView>,
}

thread_local! {
    static RENDERERS: RefCell<HashMap<String, Renderer>> = RefCell::new(HashMap::new());
}

/// Called once the document has loaded; the probe waits for it.
pub type OnLoaded = Box<dyn Fn() + 'static>;

fn main_thread() -> Result<MainThreadMarker, String> {
    MainThreadMarker::new()
        .ok_or_else(|| "the html preview renderer runs on the main thread".to_string())
}

/// Builds a renderer for `document` and puts it in `window` at `placement`.
/// Replaces a renderer already open under `id`.
pub fn open(
    window: &tauri::Window,
    id: &str,
    document: String,
    placement: Option<Placement>,
    observations: Arc<Observations>,
    on_loaded: Option<OnLoaded>,
) -> Result<(), String> {
    let mtm = main_thread()?;
    close(id)?;

    let responder = DocumentResponder::new(document);
    let served = observations.clone();
    let navigation = observations.clone();
    let windows = observations;
    let webview = WebViewBuilder::new()
        .with_url(DOCUMENT_URL)
        .with_custom_protocol(SCHEME.to_string(), move |_id, request| {
            responder.respond(request.uri().path(), &served)
        })
        .with_navigation_handler(move |url| navigation.decide_navigation(&url))
        .with_new_window_req_handler(move |_url, _features| {
            windows.decide_new_window();
            NewWindowResponse::Deny
        })
        .with_on_page_load_handler(move |event, _url| {
            if let (PageLoadEvent::Finished, Some(loaded)) = (event, &on_loaded) {
                loaded();
            }
        })
        .with_incognito(RENDERER_CONFIG.incognito)
        .with_devtools(RENDERER_CONFIG.devtools)
        .with_clipboard(RENDERER_CONFIG.clipboard)
        .with_autoplay(RENDERER_CONFIG.autoplay)
        .with_focused(false)
        .with_visible(false)
        .build_as_child(window)
        .map_err(|e| format!("html preview renderer failed to start: {e}"))?;

    let page = webview.webview();
    // SAFETY: `build_as_child` has just added the page to the window's content view.
    let parent = unsafe { page.superview() }.ok_or("html preview renderer has no parent view")?;
    let clip = NSView::initWithFrame(mtm.alloc(), NSRect::ZERO);
    if clip.respondsToSelector(sel!(setClipsToBounds:)) {
        clip.setClipsToBounds(true);
    }
    clip.setHidden(true);
    page.removeFromSuperview();
    clip.addSubview(&page);
    parent.addSubview(&clip);
    page.setHidden(false);

    let renderer = Renderer { webview, clip };
    place_renderer(&renderer, placement);
    RENDERERS.with(|all| all.borrow_mut().insert(id.to_string(), renderer));
    Ok(())
}

/// Moves a renderer; `None` hides it.
pub fn place(id: &str, placement: Option<Placement>) -> Result<(), String> {
    main_thread()?;
    with_renderer(id, |renderer| place_renderer(renderer, placement))
}

pub fn close(id: &str) -> Result<(), String> {
    main_thread()?;
    if let Some(renderer) = RENDERERS.with(|all| all.borrow_mut().remove(id)) {
        let Renderer { webview, clip } = renderer;
        drop(webview);
        clip.removeFromSuperview();
    }
    Ok(())
}

pub fn close_all() {
    if MainThreadMarker::new().is_none() {
        return;
    }
    let ids: Vec<String> = RENDERERS.with(|all| all.borrow().keys().cloned().collect());
    for id in ids {
        let _ = close(&id);
    }
}

/// Runs `js` in a renderer and hands its JSON-encoded result to `done`.
/// The host asks; the page has no way to send anything back on its own.
pub fn evaluate(id: &str, js: &str, done: impl Fn(String) + Send + 'static) -> Result<(), String> {
    main_thread()?;
    with_renderer(id, |renderer| {
        renderer.webview.evaluate_script_with_callback(js, done)
    })?
    .map_err(|e| e.to_string())
}

fn with_renderer<T>(id: &str, f: impl FnOnce(&Renderer) -> T) -> Result<T, String> {
    RENDERERS
        .with(|all| all.borrow().get(id).map(f))
        .ok_or_else(|| format!("no html preview renderer {id}"))
}

fn place_renderer(renderer: &Renderer, placement: Option<Placement>) {
    let Some(frames) = placement.as_ref().and_then(layout) else {
        renderer.clip.setHidden(true);
        return;
    };
    // SAFETY: the clip view was added to the window's content view in `open`.
    let Some(parent) = (unsafe { renderer.clip.superview() }) else {
        renderer.clip.setHidden(true);
        return;
    };
    renderer.clip.setFrame(in_parent(&parent, frames.clip));
    renderer
        .webview
        .webview()
        .setFrame(in_parent(&renderer.clip, frames.page_in_clip));
    renderer.clip.setHidden(false);
}

/// A rect in a top-down coordinate space, as a frame in `parent`, which may count y from the bottom.
fn in_parent(parent: &NSView, rect: Rect) -> NSRect {
    let y = if parent.isFlipped() {
        rect.y
    } else {
        parent.bounds().size.height - rect.y - rect.h
    };
    NSRect::new(NSPoint::new(rect.x, y), NSSize::new(rect.w, rect.h))
}
