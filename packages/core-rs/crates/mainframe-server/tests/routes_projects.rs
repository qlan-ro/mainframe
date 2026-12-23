//! Integration tests for `routes/projects.rs`: the DB-backed endpoints
//! (list/get/create/409) and the DELETE failure response when no ChatManager is
//! wired.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::json;
use support::spawn_test_server;
use tempfile::TempDir;

#[tokio::test]
async fn create_then_get_by_id() {
    let server = spawn_test_server(None).await;
    let created: serde_json::Value = reqwest::Client::new()
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": "/tmp/proj-a", "name": "Proj A" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(created["success"], true);
    let id = created["data"]["id"].as_str().unwrap();

    let fetched: serde_json::Value = reqwest::get(server.http_url(&format!("/api/projects/{id}")))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(fetched["data"]["path"], "/tmp/proj-a");
    assert_eq!(fetched["data"]["name"], "Proj A");
}

#[tokio::test]
async fn get_missing_returns_404() {
    let server = spawn_test_server(None).await;
    let resp = reqwest::get(server.http_url("/api/projects/does-not-exist"))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(
        body,
        json!({ "success": false, "error": "Project not found" })
    );
}

#[tokio::test]
async fn create_missing_path_returns_400() {
    let server = spawn_test_server(None).await;
    let resp = reqwest::Client::new()
        .post(server.http_url("/api/projects"))
        .json(&json!({ "name": "no path" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    // The Zod v4 wording, with no field prefix.
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(
        body["error"],
        "Invalid input: expected string, received undefined"
    );
}

#[tokio::test]
async fn create_empty_path_returns_400_zod_message() {
    let server = spawn_test_server(None).await;
    let resp = reqwest::Client::new()
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": "" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(
        body["error"],
        "Too small: expected string to have >=1 characters"
    );
}

#[tokio::test]
async fn create_duplicate_path_returns_409_with_existing() {
    let server = spawn_test_server(None).await;
    let client = reqwest::Client::new();
    let first: serde_json::Value = client
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": "/tmp/proj-dup" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let existing_id = first["data"]["id"].as_str().unwrap().to_string();

    let resp = client
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": "/tmp/proj-dup" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CONFLICT);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body["success"], false);
    assert_eq!(body["error"], "Project already registered");
    assert_eq!(body["data"]["id"], existing_id);
}

#[cfg(unix)]
#[tokio::test]
async fn a_linked_folder_is_registered_once_under_its_real_path() {
    let server = spawn_test_server(None).await;
    let dir = TempDir::new().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let (real, link) = (root.join("releases"), root.join("current"));
    std::fs::create_dir(&real).unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    let add = async |path: &std::path::Path| {
        let request = reqwest::Client::new().post(server.http_url("/api/projects"));
        let response = request.json(&json!({ "path": path })).send().await.unwrap();
        let status = response.status();
        (status, response.json::<serde_json::Value>().await.unwrap())
    };

    let (status, added) = add(&link).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(added["data"]["path"], json!(real));
    assert_eq!(added["data"]["name"], "current");
    let added = added["data"]["id"].as_str().unwrap().to_owned();

    let (old, old_link) = (root.join("old"), root.join("old-link"));
    std::fs::create_dir(&old).unwrap();
    std::os::unix::fs::symlink(&old, &old_link).unwrap();
    let stored_as_link = server.create_project(old_link.to_str().unwrap()).await;

    for (path, id) in [(&link, &added), (&real, &added), (&old, &stored_as_link)] {
        let (status, again) = add(path).await;
        assert_eq!(status, StatusCode::CONFLICT, "{}", path.display());
        assert_eq!(again["data"]["id"], json!(id));
    }
}

#[tokio::test]
async fn delete_removes_the_registered_project() {
    let server = spawn_test_server(None).await;
    let created: serde_json::Value = reqwest::Client::new()
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": "/tmp/proj-del" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = created["data"]["id"].as_str().unwrap();
    let resp = reqwest::Client::new()
        .delete(server.http_url(&format!("/api/projects/{id}")))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let response = reqwest::get(server.http_url(&format!("/api/projects/{id}")))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

// ── availability ────────────────────────────────────────────────────────────

#[tokio::test]
async fn list_marks_a_project_whose_directory_is_gone_unavailable() {
    let server = spawn_test_server(None).await;
    let client = reqwest::Client::new();

    let live_dir = TempDir::new().unwrap();
    let live_path = live_dir.path().canonicalize().unwrap();

    let dead_dir = TempDir::new().unwrap();
    let dead_path = dead_dir.path().to_string_lossy().to_string();
    drop(dead_dir); // directory no longer exists on disk

    client
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": live_path }))
        .send()
        .await
        .unwrap();
    client
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": dead_path }))
        .send()
        .await
        .unwrap();

    let body: serde_json::Value = reqwest::get(server.http_url("/api/projects"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let projects = body["data"].as_array().unwrap();

    let live_entry = projects
        .iter()
        .find(|p| p["path"] == json!(live_path))
        .expect("live project present in list");
    let dead_entry = projects
        .iter()
        .find(|p| p["path"] == json!(dead_path))
        .expect("dead project present in list");

    assert_eq!(live_entry["available"], true);
    assert_eq!(dead_entry["available"], false);
}

#[tokio::test]
async fn get_one_carries_availability() {
    let server = spawn_test_server(None).await;
    let client = reqwest::Client::new();

    let dead_dir = TempDir::new().unwrap();
    let dead_path = dead_dir.path().to_string_lossy().to_string();
    drop(dead_dir);
    let dead_id = server.create_project(&dead_path).await;

    let dead_fetched: serde_json::Value =
        reqwest::get(server.http_url(&format!("/api/projects/{dead_id}")))
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    assert_eq!(dead_fetched["data"]["available"], false);

    let live_dir = TempDir::new().unwrap();
    let live_id = client
        .post(server.http_url("/api/projects"))
        .json(&json!({ "path": live_dir.path().to_string_lossy() }))
        .send()
        .await
        .unwrap()
        .json::<serde_json::Value>()
        .await
        .unwrap()["data"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let live_fetched: serde_json::Value =
        reqwest::get(server.http_url(&format!("/api/projects/{live_id}")))
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    assert_eq!(live_fetched["data"]["available"], true);
}
