use super::*;

// ── Renderer configuration ───────────────────────────────────────────────────

#[test]
fn renderer_has_no_ipc_scripts_or_app_protocols_and_shares_nothing() {
    // The isolation the probe checks starts here: a webview built without an
    // IPC handler has no `webkit.messageHandlers.ipc` and no `window.ipc`, and
    // one without Tauri's scripts and schemes has no `__TAURI_INTERNALS__`,
    // `tauri:` or `ipc:`. Its data store is private and it exposes no tools.
    assert_eq!(
        RENDERER_CONFIG,
        RendererConfig {
            ipc_handler: false,
            initialization_scripts: 0,
            extra_schemes: 0,
            incognito: true,
            devtools: false,
            clipboard: false,
            autoplay: false,
            downloads: false,
        }
    );
}

/// The renderer's builder, read as text: the calls that would give a page a
/// way into the app must not appear in it at all, and the handlers that keep
/// it in place must. A positive check on configuration, not on behaviour.
#[cfg(target_os = "macos")]
#[test]
fn native_builder_never_attaches_an_ipc_handler_or_scripts() {
    let source = include_str!("native_macos.rs");
    for forbidden in [
        "with_ipc_handler",
        "with_initialization_script",
        "with_asynchronous_custom_protocol",
        "with_download_started_handler",
        "with_devtools(true)",
        "with_incognito(false)",
        "WebviewBuilder",
        "add_child",
    ] {
        assert!(
            !source.contains(forbidden),
            "native_macos.rs must not call {forbidden}"
        );
    }
    for required in [
        "with_navigation_handler",
        "with_new_window_req_handler",
        "with_incognito(RENDERER_CONFIG.incognito)",
        "with_devtools(RENDERER_CONFIG.devtools)",
        "build_as_child",
    ] {
        assert!(
            source.contains(required),
            "native_macos.rs must call {required}"
        );
    }
    assert_eq!(
        source.matches("with_custom_protocol(").count(),
        1,
        "the renderer registers exactly one scheme, its own"
    );
}

#[test]
fn document_policy_sandboxes_and_blocks_every_request() {
    let directives: Vec<&str> = DOCUMENT_CSP.split(';').map(str::trim).collect();
    for expected in [
        "default-src 'none'",
        "connect-src 'none'",
        "frame-src 'none'",
        "child-src 'none'",
        "worker-src 'none'",
        "object-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        "sandbox allow-scripts",
    ] {
        assert!(
            directives.contains(&expected),
            "missing `{expected}` in {DOCUMENT_CSP}"
        );
    }
    // The sandbox grants scripts and nothing else: no same-origin, popups or navigation.
    let sandbox = directives
        .iter()
        .find(|d| d.starts_with("sandbox"))
        .unwrap();
    assert_eq!(*sandbox, "sandbox allow-scripts");
}

#[test]
fn no_capability_names_the_renderer() {
    // The renderer is not a Tauri webview, so no capability can reach it. Keep
    // it that way: a capability scoped to a preview renderer label would mean
    // someone moved it onto Tauri's IPC-carrying webviews.
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities");
    for entry in std::fs::read_dir(dir).expect("capabilities dir") {
        let path = entry.expect("entry").path();
        let text = std::fs::read_to_string(&path).expect("capability file");
        assert!(
            !text.contains("html-preview"),
            "{} grants to the html preview renderer",
            path.display()
        );
        assert!(
            !text.contains(SCHEME),
            "{} names the renderer's scheme",
            path.display()
        );
    }
}

// ── Navigation and windows ───────────────────────────────────────────────────

#[test]
fn navigation_allows_only_the_first_document_load() {
    let seen = Observations::default();
    assert!(seen.decide_navigation(DOCUMENT_URL));
    assert!(
        !seen.decide_navigation(DOCUMENT_URL),
        "a reload is a navigation too"
    );
    assert!(!seen.decide_navigation("mfpreview://localhost/elsewhere"));
    assert!(!seen.decide_navigation("https://example.com/"));
    assert!(!seen.decide_navigation("about:blank"));
    let snapshot = seen.snapshot();
    assert_eq!(snapshot.navigations_allowed, 1);
    assert_eq!(snapshot.navigations_blocked, 4);
}

#[test]
fn navigation_refuses_anything_before_the_document() {
    let seen = Observations::default();
    assert!(!seen.decide_navigation("https://example.com/"));
    assert!(seen.decide_navigation(DOCUMENT_URL));
}

#[test]
fn new_windows_are_always_refused() {
    let seen = Observations::default();
    assert!(!seen.decide_new_window());
    assert!(!seen.decide_new_window());
    assert_eq!(seen.snapshot().new_windows_blocked, 2);
}

// ── Scheme responses ─────────────────────────────────────────────────────────

#[test]
fn document_is_served_once_with_the_policy_header() {
    let seen = Observations::default();
    let responder = DocumentResponder::new("<p>hi</p>".into());

    let first = responder.respond("/", &seen);
    assert_eq!(first.status(), 200);
    assert_eq!(first.body().as_ref(), b"<p>hi</p>");
    assert_eq!(
        first.headers()[http::header::CONTENT_SECURITY_POLICY],
        DOCUMENT_CSP
    );

    let again = responder.respond("/", &seen);
    assert_eq!(again.status(), 404);
    assert!(again.body().is_empty());
    assert_eq!(
        again.headers()[http::header::CONTENT_SECURITY_POLICY],
        DOCUMENT_CSP
    );
    assert_eq!(seen.snapshot().extra_requests, 1);
}

#[test]
fn other_paths_get_nothing_and_are_counted() {
    let seen = Observations::default();
    let responder = DocumentResponder::new("doc".into());
    assert_eq!(responder.respond("/probe-navigation", &seen).status(), 404);
    assert_eq!(responder.respond("/", &seen).status(), 200);
    assert_eq!(seen.snapshot().extra_requests, 1);
}

// ── Ids and placement ────────────────────────────────────────────────────────

#[test]
fn ids_are_short_and_plain() {
    assert!(valid_id("preview-1"));
    assert!(valid_id("probe_2"));
    assert!(!valid_id(""));
    assert!(!valid_id("a/b"));
    assert!(!valid_id("x y"));
    assert!(!valid_id(&"a".repeat(65)));
}

fn rect(x: f64, y: f64, w: f64, h: f64) -> Rect {
    Rect { x, y, w, h }
}

#[test]
fn a_page_fully_in_view_is_shown_whole() {
    let frames = layout(&Placement {
        frame: rect(10.0, 100.0, 400.0, 320.0),
        clip: rect(0.0, 50.0, 800.0, 600.0),
    })
    .expect("visible");
    assert_eq!(frames.clip, rect(10.0, 100.0, 400.0, 320.0));
    assert_eq!(frames.page_in_clip, rect(0.0, 0.0, 400.0, 320.0));
}

#[test]
fn a_page_scrolled_partly_above_the_view_is_clipped_not_squashed() {
    // The transcript starts at y=50; the page's top 70 px are scrolled above it.
    let frames = layout(&Placement {
        frame: rect(10.0, -20.0, 400.0, 320.0),
        clip: rect(0.0, 50.0, 800.0, 600.0),
    })
    .expect("visible");
    assert_eq!(frames.clip, rect(10.0, 50.0, 400.0, 250.0));
    // The page keeps its full size and moves up inside the clip.
    assert_eq!(frames.page_in_clip, rect(0.0, -70.0, 400.0, 320.0));
}

#[test]
fn a_page_out_of_view_or_without_size_is_hidden() {
    let clip = rect(0.0, 50.0, 800.0, 600.0);
    assert_eq!(
        layout(&Placement {
            frame: rect(0.0, 700.0, 400.0, 320.0),
            clip
        }),
        None
    );
    assert_eq!(
        layout(&Placement {
            frame: rect(0.0, 100.0, 0.0, 320.0),
            clip
        }),
        None
    );
    assert_eq!(
        layout(&Placement {
            frame: rect(0.0, f64::NAN, 400.0, 320.0),
            clip
        }),
        None
    );
}
