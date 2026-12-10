use super::*;
use axum::http::StatusCode;
use std::time::Duration;

/// What a request for a version of `abc` that isn't cached answers: the
/// redirect's target, or the fallback page. `download` of `None` forbids one.
async fn answer(
    data_dir: &FsPath,
    path: &str,
    download: Option<Result<Option<&str>, AdapterError>>,
) -> Result<String, String> {
    let download = || async {
        let ready = |version: &str| ReadyPreview {
            version: version.to_string(),
            title: "T".to_string(),
        };
        let outcome = download.expect("this request must not download");
        outcome.map(|version| version.map(ready))
    };
    let unavailable = || (StatusCode::GONE, unavailable_page("abc")).into_response();
    let response = missing_version(data_dir, "abc", path, download, unavailable).await;
    if let Some(location) = response.headers().get("location") {
        return Ok(location.to_str().expect("ascii").to_string());
    }
    let body = axum::body::to_bytes(response.into_body(), usize::MAX);
    Err(String::from_utf8(body.await.expect("body").to_vec()).expect("utf8"))
}

#[tokio::test]
async fn a_stale_tab_moves_to_the_newest_cached_version_without_downloading() {
    let dir = tempfile::tempdir().expect("tempdir");
    for (version, age) in [("old", 3_600), ("new", 60)] {
        let version = cache::version_dir(dir.path(), "abc", version);
        std::fs::create_dir_all(&version).expect("mkdir");
        let meta = std::fs::File::create(version.join(META_FILE)).expect("create");
        let opened = SystemTime::now() - Duration::from_secs(age);
        meta.set_modified(opened).expect("set modified");
    }

    let moved = answer(dir.path(), "index", None).await;
    assert_eq!(moved.as_deref(), Ok("/api/artifact-preview/abc/new/index"));
}

#[tokio::test]
async fn with_nothing_cached_only_the_page_itself_downloads_the_current_version() {
    let dir = tempfile::tempdir().expect("tempdir");
    let restored = answer(dir.path(), "index", Some(Ok(Some("v2")))).await;
    let current = "/api/artifact-preview/abc/v2/index";
    assert_eq!(restored.as_deref(), Ok(current));

    let deleted = AdapterError::Message("artifact not found".to_string());
    for (case, path, download) in [
        ("a board file", "project/Main.dc.html", None),
        ("a deleted artifact", "index", Some(Err(deleted))),
        ("docs", "index", Some(Ok(None))),
    ] {
        let page = answer(dir.path(), path, download).await.expect_err(case);
        let link = r#"<a href="https://claude.ai/artifact/abc" target="_blank""#;
        assert!(page.contains(link), "{case}: {page}");
    }
}
