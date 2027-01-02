//! Integration tests for named projects and folder links over HTTP.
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

async fn send(
    server: &TestServer,
    method: &str,
    path: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let client = reqwest::Client::new();
    let url = server.http_url(path);
    let request = match method {
        "POST" => client.post(url),
        "PUT" => client.put(url),
        _ => client.get(url),
    };
    let request = match body {
        Some(body) => request.json(&body),
        None => request,
    };
    let response = request.send().await.unwrap();
    (response.status(), response.json().await.unwrap())
}

fn path_of(dir: &TempDir) -> String {
    dir.path().to_string_lossy().into_owned()
}

/// Removes the managed-project root these tests create beside the data dir.
struct ManagedRoot(std::path::PathBuf);

impl ManagedRoot {
    fn of(server: &TestServer) -> Self {
        let data_dir = &server.ctx.core.data_dir;
        let name = data_dir.file_name().unwrap().to_string_lossy();
        Self(data_dir.with_file_name(format!("{name}-projects")))
    }
}

impl Drop for ManagedRoot {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[tokio::test]
async fn a_name_alone_creates_a_project_in_a_managed_directory() {
    let server = spawn_test_server(None).await;
    let root = ManagedRoot::of(&server);

    let (status, body) = send(
        &server,
        "POST",
        "/api/projects/named",
        Some(json!({ "name": " Northwind " })),
    )
    .await;

    assert_eq!(status, StatusCode::OK, "{body}");
    let project = &body["data"];
    assert_eq!(
        (project["name"].clone(), project["kind"].clone()),
        (json!("Northwind"), json!("named"))
    );
    let dir = std::path::PathBuf::from(project["path"].as_str().unwrap());
    assert!(
        dir.starts_with(&root.0) && dir.is_dir(),
        "{}",
        dir.display()
    );
    assert!(!dir.starts_with(&server.ctx.core.data_dir));
    let id = project["id"].as_str().unwrap();
    let (_, fetched) = send(&server, "GET", &format!("/api/projects/{id}"), None).await;
    assert_eq!(fetched["data"]["available"], true);
    let (_, folders) = send(&server, "GET", &format!("/api/projects/{id}/folders"), None).await;
    assert_eq!(folders["data"], json!([]));
}

#[tokio::test]
async fn projects_share_a_folder_and_unlinking_one_leaves_the_rest() {
    let server = spawn_test_server(None).await;
    let _root = ManagedRoot::of(&server);
    let studio = TempDir::new().unwrap();
    std::fs::write(studio.path().join("brief.md"), "Launch").unwrap();
    let folders = json!([path_of(&studio)]);
    let mut ids = Vec::new();
    for name in ["Northwind", "Studio"] {
        let body = json!({ "name": name, "folders": folders });
        let (status, created) = send(&server, "POST", "/api/projects/named", Some(body)).await;
        assert_eq!(
            (status, created["data"]["path"].clone()),
            (StatusCode::OK, json!(path_of(&studio)))
        );
        ids.push(created["data"]["id"].as_str().unwrap().to_string());
    }
    assert_legacy_registration(&server, &studio).await;

    let north = format!("/api/projects/{}/folders", ids[0]);
    let (status, saved) = send(
        &server,
        "PUT",
        &north,
        Some(json!({ "folders": [], "expectedFolders": folders })),
    )
    .await;
    assert_eq!((status, saved["data"].clone()), (StatusCode::OK, json!([])));

    let (_, north_project) = send(&server, "GET", &format!("/api/projects/{}", ids[0]), None).await;
    let north_dir = north_project["data"]["path"].as_str().unwrap();
    assert_ne!(north_dir, path_of(&studio));
    assert!(
        std::path::Path::new(north_dir).is_dir(),
        "managed fallback exists"
    );
    let (_, studio_folders) = send(
        &server,
        "GET",
        &format!("/api/projects/{}/folders", ids[1]),
        None,
    )
    .await;
    assert_eq!(studio_folders["data"], folders);
    assert_eq!(
        std::fs::read_to_string(studio.path().join("brief.md")).unwrap(),
        "Launch"
    );
}

async fn assert_legacy_registration(server: &TestServer, studio: &TempDir) {
    let (status, legacy) = send(
        server,
        "POST",
        "/api/projects",
        Some(json!({ "path": path_of(studio) })),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "a link does not claim the legacy path: {legacy}"
    );
}

async fn named_with_links(server: &TestServer, links: &Value) -> String {
    let body = json!({ "name": "Ordered", "folders": links });
    let (status, created) = send(server, "POST", "/api/projects/named", Some(body)).await;
    assert_eq!(status, StatusCode::OK, "{created}");
    format!(
        "/api/projects/{}/folders",
        created["data"]["id"].as_str().unwrap()
    )
}

#[tokio::test]
async fn folder_links_keep_their_order() {
    let server = spawn_test_server(None).await;
    let (a, b) = (TempDir::new().unwrap(), TempDir::new().unwrap());
    let route = named_with_links(&server, &json!([path_of(&a)])).await;
    let order = json!([path_of(&b), path_of(&a)]);

    let (status, saved) = send(
        &server,
        "PUT",
        &route,
        Some(json!({ "folders": order, "expectedFolders": [path_of(&a)] })),
    )
    .await;

    assert_eq!(
        (status, saved["data"].clone()),
        (StatusCode::OK, order.clone())
    );
    let (_, listed) = send(&server, "GET", &route, None).await;
    assert_eq!(listed["data"], order);
}

async fn assert_refused(
    server: &TestServer,
    method: &str,
    path: &str,
    body: Value,
    expected: StatusCode,
) {
    let (status, reply) = send(server, method, path, Some(body.clone())).await;
    assert_eq!(
        (status, reply["success"].clone()),
        (expected, json!(false)),
        "{body}: {reply}"
    );
}

#[tokio::test]
async fn a_named_project_needs_a_name_and_valid_folders() {
    let server = spawn_test_server(None).await;
    for body in [
        json!({ "name": "  " }),
        json!({ "name": "X", "folders": ["rel"] }),
        json!({}),
    ] {
        assert_refused(
            &server,
            "POST",
            "/api/projects/named",
            body,
            StatusCode::BAD_REQUEST,
        )
        .await;
    }
    let (_, listed) = send(&server, "GET", "/api/projects", None).await;
    assert_eq!(listed["data"], json!([]), "nothing was created");
}

#[tokio::test]
async fn bad_link_changes_are_refused_and_leave_links_alone() {
    let server = spawn_test_server(None).await;
    let a = TempDir::new().unwrap();
    let links = json!([path_of(&a)]);
    let route = named_with_links(&server, &links).await;
    let bad = StatusCode::BAD_REQUEST;
    assert_refused(
        &server,
        "PUT",
        &route,
        json!({ "folders": ["/no/such/dir/x"], "expectedFolders": links }),
        bad,
    )
    .await;
    assert_refused(&server, "PUT", &route, json!({}), bad).await;
    let legacy = server.create_project(&path_of(&a)).await;
    let legacy = format!("/api/projects/{legacy}/folders");
    let empty = json!({ "folders": [], "expectedFolders": [] });
    assert_refused(&server, "PUT", &legacy, empty.clone(), StatusCode::CONFLICT).await;
    let unknown = "/api/projects/nope/folders";
    assert_refused(&server, "PUT", unknown, empty, StatusCode::NOT_FOUND).await;
    let (status, _) = send(&server, "GET", unknown, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, unchanged) = send(&server, "GET", &route, None).await;
    assert_eq!(unchanged["data"], links);
}

#[tokio::test]
async fn retrying_create_returns_one_project_and_one_managed_directory() {
    let server = spawn_test_server(None).await;
    let root = ManagedRoot::of(&server);
    let route = "/api/projects/named";
    let input = Some(json!({"name":"Northwind","requestId":"create-1"}));
    let ((a, first), (b, second)) = tokio::join!(
        send(&server, "POST", route, input.clone()),
        send(&server, "POST", route, input)
    );
    assert_eq!((a, b), (StatusCode::OK, StatusCode::OK));
    assert_eq!(first["data"]["id"], second["data"]["id"]);
    assert_eq!(std::fs::read_dir(root.0.as_path()).unwrap().count(), 1);
}

#[tokio::test]
async fn stale_folders_cannot_remove_a_concurrent_link() {
    let server = spawn_test_server(None).await;
    let (a, b) = (TempDir::new().unwrap(), TempDir::new().unwrap());
    let latest = json!([path_of(&a), path_of(&b)]);
    let route = named_with_links(&server, &latest).await;
    let stale = json!({"expectedFolders":[path_of(&a)],"folders":[]});
    let _root = ManagedRoot::of(&server);
    assert_refused(&server, "PUT", &route, stale, StatusCode::CONFLICT).await;
    let (_, listed) = send(&server, "GET", &route, None).await;
    assert_eq!(listed["data"], latest);
}
