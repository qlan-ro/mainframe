//! Projects whose folder is reached through a link.
#![cfg(unix)]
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

/// Its tasks and automations hang on the id.
#[tokio::test]
async fn a_project_registered_through_a_link_keeps_its_id_when_removed_and_added_again() {
    let server = spawn_test_server(None).await;
    let client = reqwest::Client::new();
    let dir = TempDir::new().unwrap();
    let root = dir.path().canonicalize().unwrap();
    for removed_by in ["the route", "a build that stored the link"] {
        let (real, link) = (
            root.join(removed_by),
            root.join(format!("{removed_by} link")),
        );
        std::fs::create_dir(&real).unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let id = server.create_project(link.to_str().unwrap()).await;
        if removed_by == "the route" {
            let url = server.http_url(&format!("/api/projects/{id}"));
            assert!(
                client
                    .delete(url)
                    .send()
                    .await
                    .unwrap()
                    .status()
                    .is_success()
            );
            std::fs::remove_file(&link).unwrap();
        } else {
            let (db, id) = (&server.ctx.core.db, id.clone());
            db.call(move |db| db.projects.remove(&id)).await.unwrap();
        }

        let request = client.post(server.http_url("/api/projects"));
        let response = request.json(&json!({ "path": real })).send().await.unwrap();
        let again: serde_json::Value = response.json().await.unwrap();
        assert_eq!(again["data"]["id"], json!(id), "removed by {removed_by}");
        assert_eq!(again["data"]["path"], json!(real));
    }
}
