//! Integration tests for `routes/files.rs` with a real project and no chat.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::{TestServer, spawn_test_server};
use tempfile::TempDir;

/// Spawn a server with a real project whose path is a tempdir containing
/// `hello.txt` and an empty `subdir/`. Returns the kept-alive tempdir + id.
async fn project_server() -> (TestServer, String, TempDir) {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("hello.txt"), "hello world\n").unwrap();
    std::fs::create_dir(dir.path().join("subdir")).unwrap();
    let server = spawn_test_server(None).await;
    let id = server.create_project(&dir.path().to_string_lossy()).await;
    (server, id, dir)
}

async fn get(server: &TestServer, path: &str) -> (StatusCode, Value) {
    get_url(&server.http_url(path)).await
}

async fn get_url(url: &str) -> (StatusCode, Value) {
    let resp = reqwest::get(url).await.unwrap();
    let status = resp.status();
    let body = resp.json::<Value>().await.unwrap();
    (status, body)
}

// ── handleTree ───────────────────────────────────────────────────────────────

#[tokio::test]
async fn tree_returns_404_envelope_when_project_not_found() {
    let server = spawn_test_server(None).await;
    let (status, body) = get(&server, "/api/projects/missing/tree?path=.").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(
        body,
        json!({ "success": false, "error": "Project not found" })
    );
}

#[tokio::test]
async fn tree_returns_array_wrapped_in_envelope_on_success() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/tree?path=.")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    let names: Vec<&str> = body["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"hello.txt"));
    assert!(names.contains(&"subdir"));
}

#[tokio::test]
async fn tree_paths_stay_project_relative_when_root_is_an_alias() {
    let dir = tempfile::tempdir().unwrap();
    let real = dir.path().join("real");
    let alias = dir.path().join("alias");
    std::fs::create_dir_all(real.join("notes")).unwrap();
    std::fs::write(real.join("notes/brief.md"), "Brief").unwrap();
    std::os::unix::fs::symlink(&real, &alias).unwrap();
    let server = spawn_test_server(None).await;
    let id = server.create_project(&alias.to_string_lossy()).await;
    let (_, body) = get(&server, &format!("/api/projects/{id}/tree?path=notes")).await;
    assert_eq!(body["data"][0]["path"], "notes/brief.md");
}

#[tokio::test]
async fn tree_returns_403_envelope_when_path_is_outside_project() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/tree?path=../../etc")).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        body,
        json!({ "success": false, "error": "Path outside project" })
    );
}

#[path = "routes_files_scope.rs"]
mod scope;

// ── handleFileContent ────────────────────────────────────────────────────────

#[tokio::test]
async fn file_content_returns_content_wrapped_in_envelope_on_success() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/files?path=hello.txt")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    assert_eq!(
        body["data"],
        json!({ "path": "hello.txt", "content": "hello world\n", "contained": true })
    );
}

#[tokio::test]
async fn file_content_returns_403_when_file_path_is_outside_project() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(
        &server,
        &format!("/api/projects/{id}/files?path=../../etc/passwd"),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        body,
        json!({ "success": false, "error": "Path outside project" })
    );
}

#[tokio::test]
async fn file_content_returns_404_when_project_not_found() {
    let server = spawn_test_server(None).await;
    let (status, body) = get(&server, "/api/projects/missing/files?path=hello.txt").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(
        body,
        json!({ "success": false, "error": "Project not found" })
    );
}

fn file_routes(server: &TestServer, id: &str, dir: &TempDir, name: &str) -> [String; 2] {
    let route = |endpoint: &str, path: &str| {
        let mut url = reqwest::Url::parse(&server.http_url(endpoint)).unwrap();
        url.query_pairs_mut().append_pair("path", path);
        url.to_string()
    };
    [
        route(&format!("/api/projects/{id}/files"), name),
        route(
            "/api/files/external",
            &dir.path().join(name).to_string_lossy(),
        ),
    ]
}

#[tokio::test]
async fn html_reads_return_the_whole_document_through_ten_mib() {
    let (server, id, dir) = project_server().await;
    for name in ["report.HtM", "report+&#.hTmL"] {
        for size in [2_097_152, 2_097_153, 10_485_760, 10_485_761] {
            let start = "<!doctype html><title>Report</title><h1>Report</h1><!--";
            let end = "--><p>End of report</p>";
            let padding = "x".repeat(size - start.len() - end.len());
            let document = format!("{start}{padding}{end}");
            std::fs::write(dir.path().join(name), &document).unwrap();
            for route in file_routes(&server, &id, &dir, name) {
                let (status, body) = get_url(&route).await;
                if size > 10_485_760 {
                    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{route} {size}");
                    assert_eq!(body["error"], "File too large (max 10MB)");
                    continue;
                }
                assert_eq!(status, StatusCode::OK, "{route} {size}");
                assert!(body["data"]["content"] == document, "{route} {size}");
                assert!(body["data"].get("encoding").is_none());
            }
        }
    }
}

#[tokio::test]
async fn non_html_text_and_base64_keep_their_limits() {
    let (server, id, dir) = project_server().await;
    let name = "report.html.txt";
    let file = std::fs::File::create(dir.path().join(name)).unwrap();
    let routes = file_routes(&server, &id, &dir, name);
    file.set_len(2_097_152).unwrap();
    for route in &routes {
        let (status, _) = get_url(route).await;
        assert_eq!(status, StatusCode::OK, "{route}");
    }
    file.set_len(2_097_153).unwrap();
    std::os::unix::fs::symlink(name, dir.path().join("alias.html")).unwrap();
    for route in routes
        .iter()
        .chain(&file_routes(&server, &id, &dir, "alias.html"))
    {
        let (status, body) = get_url(route).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{route}");
        assert_eq!(body["error"], "File too large (max 2MB)");
    }
    file.set_len(10_485_760).unwrap();
    for route in &routes {
        let (status, body) = get_url(&format!("{route}&encoding=base64")).await;
        assert_eq!(status, StatusCode::OK, "{route}");
        assert_eq!(body["data"]["encoding"], "base64");
    }
    file.set_len(10_485_761).unwrap();
    for route in &routes {
        let (status, body) = get_url(&format!("{route}&encoding=base64")).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{route}");
        assert_eq!(body["error"], "File too large (max 10MB)");
    }
}

#[tokio::test]
async fn html_reads_reject_denied_targets_and_directories() {
    let (server, id, dir) = project_server().await;
    let outside = tempfile::tempdir().unwrap();
    let blocked = outside.path().join(".gnupg");
    std::fs::create_dir(&blocked).unwrap();
    let target = blocked.join("report.html");
    std::fs::write(&target, "private").unwrap();
    std::os::unix::fs::symlink(&target, dir.path().join("link.html")).unwrap();
    for route in file_routes(&server, &id, &dir, "link.html") {
        let (status, _) = get_url(&route).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{route}");
    }

    std::fs::create_dir(dir.path().join("folder.htm")).unwrap();
    for route in file_routes(&server, &id, &dir, "folder.htm") {
        let (status, body) = get_url(&route).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{route}");
        assert_eq!(body["error"], "Path is not a file", "{route}");
    }
}

// ── handleSearchFiles ────────────────────────────────────────────────────────

#[tokio::test]
async fn search_files_returns_empty_array_for_empty_query() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/search/files?q=")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "success": true, "data": [] }));
}

#[tokio::test]
async fn search_files_returns_matching_files_in_envelope() {
    let (server, id, _dir) = project_server().await;
    let (status, body) = get(&server, &format!("/api/projects/{id}/search/files?q=hello")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    assert!(body["data"].is_array());
    let names: Vec<&str> = body["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"hello.txt"));
}

#[tokio::test]
async fn search_files_keeps_to_a_folder_before_it_counts() {
    let (server, id, dir) = project_server().await;
    for folder in ["lib", "src/sub", "srcs"] {
        std::fs::create_dir_all(dir.path().join(folder)).unwrap();
    }
    let many = (0..210).map(|index| format!("lib/index{index}.ts"));
    for file in many.chain(["src/sub/index.ts", "srcs/index.ts"].map(String::from)) {
        std::fs::write(dir.path().join(file), "").unwrap();
    }

    let path = format!("/api/projects/{id}/search/files?q=index&limit=1&path=src");
    let (_, body) = get(&server, &path).await;
    assert_eq!(body["data"].as_array().unwrap().len(), 1, "{body}");
    assert_eq!(body["data"][0]["path"], "src/sub/index.ts");
}

#[tokio::test]
async fn search_files_prefers_names_before_matching_parent_paths() {
    let (server, id, dir) = project_server().await;
    std::fs::create_dir_all(dir.path().join(".agents/skills/azure-devops-cli")).unwrap();
    std::fs::write(
        dir.path().join(".agents/skills/azure-devops-cli/SKILL.md"),
        "skill",
    )
    .unwrap();
    std::fs::write(dir.path().join("azure-devops.md"), "agent").unwrap();

    let (status, body) = get(
        &server,
        &format!("/api/projects/{id}/search/files?q=azure-devops"),
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    let paths: Vec<&str> = body["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["path"].as_str().unwrap())
        .collect();
    assert_eq!(paths[0], "azure-devops.md");
    assert!(paths.contains(&".agents/skills/azure-devops-cli/SKILL.md"));
}
