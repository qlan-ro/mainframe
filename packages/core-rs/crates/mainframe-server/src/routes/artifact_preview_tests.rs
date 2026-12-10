use super::*;

const POLICY: &str = "sandbox allow-scripts; default-src 'none'";
const PICKER: &str = "<script src=\"/picker.js\"></script>";

struct Fixture {
    _dir: tempfile::TempDir,
    root: PathBuf,
}

fn fixture(files: &[(&str, &str)]) -> Fixture {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = std::fs::canonicalize(dir.path()).expect("canonical");
    let root = root.join("cache/slug/1");
    std::fs::create_dir_all(root.join("project/slides")).expect("mkdir");
    std::fs::create_dir_all(root.join("artifact-type")).expect("mkdir");
    for (path, content) in files {
        std::fs::write(root.join(path), content).expect("write");
    }
    Fixture { _dir: dir, root }
}

impl Fixture {
    fn preview(&self) -> Preview<'_> {
        Preview {
            root: &self.root,
            policy: POLICY,
            picker: PICKER,
        }
    }
}

async fn body(response: Response) -> String {
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX);
    String::from_utf8(bytes.await.expect("body").to_vec()).expect("utf8")
}

#[test]
fn only_claude_ai_artifact_urls_are_accepted() {
    for (url, slug) in [
        ("https://claude.ai/artifact/V1LAdj_r-X", Some("V1LAdj_r-X")),
        ("https://claude.ai/artifact/", None),
        ("https://claude.ai/artifact/a/../b", None),
        ("https://claude.ai/artifact/a?x=1", None),
        ("https://claude.ai.evil.example/artifact/a", None),
    ] {
        assert_eq!(slug_of(url), slug, "{url}");
    }
}

#[test]
fn a_page_may_only_reach_its_own_version_and_the_artifact_cdns() {
    let policy = sandbox_policy("abc", "179-0618");
    assert!(policy.starts_with("sandbox allow-scripts;"));
    assert!(policy.contains("connect-src http://127.0.0.1:*/api/artifact-preview/abc/179-0618/ "));
    assert!(policy.contains("https://unpkg.com"));
    assert!(!policy.contains("allow-same-origin"));
}

#[tokio::test]
async fn nothing_outside_the_version_or_internal_is_read() {
    let state = "project/.design-canvas.state.json";
    let fx = fixture(&[(".preview.json", "{}"), (state, "{}")]);
    let secret = fx.root.parent().expect("parent").join("secret.html");
    std::fs::write(&secret, "secret").expect("write");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&secret, fx.root.join("link.html")).expect("link");

    for path in [
        ".preview.json",
        "../secret.html",
        "/etc/passwd",
        "link.html",
    ] {
        assert!(read_inside(&fx.root, path).await.is_none(), "{path}");
    }
    let dotfile = read_inside(&fx.root, state).await;
    assert!(dotfile.is_some(), "an artifact's own dotfile is content");
}

#[tokio::test]
async fn files_are_served_by_type_in_the_sandbox_and_pages_run_the_picker_first() {
    let fx = fixture(&[
        (
            "page.html",
            "<!doctype html><HEAD lang=\"en\"><script>a</script></HEAD>",
        ),
        ("headless.html", "<h1>hi</h1>"),
        ("project/style.css", "body{}"),
        ("project/app.jsx", "function App() {}"),
        ("notes.txt", "text"),
        (cache::RUNTIME_FILE, "// runtime"),
    ]);
    let page = format!("<!doctype html><HEAD lang=\"en\">{PICKER}<script>a</script></HEAD>");
    let headless = format!("<h1>hi</h1>{PICKER}");
    for (path, status, content_type, content) in [
        ("page.html", 200, HTML_TYPE, page.as_str()),
        ("headless.html", 200, HTML_TYPE, &headless),
        (
            "project/style.css",
            200,
            "text/css; charset=utf-8",
            "body{}",
        ),
        // In-page compilers fetch JSX and run it as a script.
        ("project/app.jsx", 200, JS_TYPE, "function App() {}"),
        // Every board asks for the runtime beside itself, at any depth.
        ("project/support.js", 200, JS_TYPE, "// runtime"),
        ("project/sub/support.js", 200, JS_TYPE, "// runtime"),
        ("notes.txt", 404, HTML_TYPE, NOT_FOUND_PAGE),
        ("gone.html", 404, HTML_TYPE, NOT_FOUND_PAGE),
    ] {
        let response = fx.preview().file(path).await;
        assert_eq!(response.status(), status, "{path}");
        assert_eq!(
            response.headers()[header::CONTENT_TYPE],
            content_type,
            "{path}"
        );
        assert_eq!(
            response.headers()[header::CONTENT_SECURITY_POLICY],
            POLICY,
            "{path}"
        );
        assert_eq!(body(response).await, content, "{path}");
    }
}

#[tokio::test]
async fn a_design_index_hands_its_layout_to_the_canvas_script_as_inert_data() {
    let canvas = r#"{"title":"</script><script>alert(1)</script>",
        "order":["Two.dc.html","One.dc.html"],"boards":{
        "One.dc.html":{"x":0,"y":0,"w":100,"h":50},"Two.dc.html":{"x":180,"y":0,"w":200,"h":60}}}"#;
    let fx = fixture(&[(CANVAS_INDEX, canvas)]);

    let page = body(fx.preview().index().await).await;
    let escaped = "&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;";
    assert!(page.contains(&format!("<title>{escaped}</title>")));
    assert!(!page.contains("<script>alert"));
    assert!(page.contains(&format!(r#"<script src="{CANVAS_ENTRY}"></script>"#)));
    let scripts = page.matches("</script>").count();
    assert_eq!(scripts, 3, "data, canvas and picker only");
    let (_, rest) = page.split_once(r#"id="mf-canvas-data">"#).expect("data");
    let (data, _) = rest.split_once("</script>").expect("data end");
    let layout = serde_json::from_str::<Value>(canvas).expect("canvas");
    assert_eq!(serde_json::from_str::<Value>(data).expect("JSON"), layout);
}

#[tokio::test]
async fn a_slide_gets_the_deck_fonts_and_hides_speaker_notes() {
    let deck = r#"{"order":["cover"],"faces":{"f":{"family":"F","href":"https://fonts.googleapis.com/x"}}}"#;
    let cover = "<section id=\"cover\"></section>";
    let fx = fixture(&[(DECK_INDEX, deck), ("project/slides/cover.html", cover)]);

    assert!(
        body(fx.preview().index().await)
            .await
            .contains("slide/cover")
    );
    let page = body(fx.preview().slide("cover").await).await;
    assert!(page.contains(r#"href="https://fonts.googleapis.com/x""#));
    assert!(page.contains("aside{display:none}"));
    assert!(page.contains(cover));
}

#[tokio::test]
async fn an_artifact_without_an_index_opens_on_its_page_picker_or_its_own_page() {
    let meta = r#"{"title":"KickOff","pages":["project/Chat redesign.html","project/Home.html"]}"#;
    let migrated = fixture(&[(".preview.json", meta)]);
    let page = body(migrated.preview().index().await).await;
    assert!(page.contains("<title>KickOff</title>"));
    assert!(page.contains(r#""project/Chat redesign.html""#));
    assert!(page.contains(r#"<label id="pages">"#));

    let untyped = fixture(&[("index.html", "<h1>plain</h1>")]);
    let page = body(untyped.preview().index().await).await;
    assert!(page.starts_with("<h1>plain</h1>"));
}
