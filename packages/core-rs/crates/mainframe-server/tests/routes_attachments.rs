//! Route tests for `attachments.rs`, against a real spawned app with a real
//! `AttachmentStore` (no mocks).
//!
//! There is no "attachment store not configured" case: `AppCtx` always carries
//! an `Arc<AttachmentStore>`, so that branch is structurally unreachable.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::spawn_test_server;

/// base64("hello").
const SMALL_IMAGE_DATA: &str = "aGVsbG8=";

fn small_image() -> Value {
    json!({ "name": "a.png", "mediaType": "image/png", "data": SMALL_IMAGE_DATA })
}

async fn post_attachments(
    server: &support::TestServer,
    chat: &str,
    body: Value,
) -> reqwest::Response {
    reqwest::Client::new()
        .post(server.http_url(&format!("/api/chats/{chat}/attachments")))
        .json(&body)
        .send()
        .await
        .unwrap()
}

#[tokio::test]
async fn returns_400_when_attachments_array_is_empty() {
    let server = spawn_test_server(None).await;
    let res = post_attachments(&server, "c1", json!({ "attachments": [] })).await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["success"], false);
}

#[tokio::test]
async fn returns_400_when_more_than_10_attachments() {
    let server = spawn_test_server(None).await;
    let attachments: Vec<Value> = (0..11)
        .map(|i| json!({ "name": format!("a{i}.png"), "mediaType": "image/png", "data": SMALL_IMAGE_DATA }))
        .collect();
    let res = post_attachments(&server, "c1", json!({ "attachments": attachments })).await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    assert_eq!(res.json::<Value>().await.unwrap()["success"], false);
}

#[tokio::test]
async fn returns_400_when_media_type_is_empty_string() {
    let server = spawn_test_server(None).await;
    let mut item = small_image();
    item["mediaType"] = json!("");
    let res = post_attachments(&server, "c1", json!({ "attachments": [item] })).await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    assert_eq!(res.json::<Value>().await.unwrap()["success"], false);
}

#[tokio::test]
async fn returns_400_when_media_type_is_missing() {
    let server = spawn_test_server(None).await;
    let res = post_attachments(
        &server,
        "c1",
        json!({ "attachments": [{ "name": "a.png", "data": SMALL_IMAGE_DATA }] }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    assert_eq!(res.json::<Value>().await.unwrap()["success"], false);
}

#[tokio::test]
async fn persists_the_decoded_size_when_the_declared_size_is_negative() {
    let server = spawn_test_server(None).await;
    let mut item = small_image();
    item["sizeBytes"] = json!(-10);
    let res = post_attachments(&server, "c1", json!({ "attachments": [item] })).await;
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    let id = body["data"]["attachments"][0]["id"].as_str().unwrap();
    let stored: Value = reqwest::get(server.http_url(&format!("/api/chats/c1/attachments/{id}")))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(stored["data"]["sizeBytes"], 5);
}

#[tokio::test]
async fn returns_400_when_base64_payload_exceeds_5mb() {
    let server = spawn_test_server(None).await;
    // 8MB of valid base64 chars → computed floor(len*3/4) = 6MB > 5MB.
    let oversized = "A".repeat(8 * 1024 * 1024);
    let res = post_attachments(
        &server,
        "c1",
        json!({ "attachments": [{ "name": "big.bin", "mediaType": "application/octet-stream", "data": oversized }] }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    let body: Value = res.json().await.unwrap();
    assert_eq!(
        body,
        json!({ "success": false, "error": "Attachment exceeds 5MB limit" })
    );
}

#[tokio::test]
async fn saves_a_valid_attachment_and_returns_metadata() {
    let server = spawn_test_server(None).await;
    let res = post_attachments(&server, "c1", json!({ "attachments": [small_image()] })).await;
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["success"], true);
    let attachments = body["data"]["attachments"].as_array().unwrap();
    assert_eq!(attachments.len(), 1);
    assert_eq!(attachments[0]["name"], "a.png");
    assert_eq!(attachments[0]["mediaType"], "image/png");
    assert_eq!(attachments[0]["kind"], "image");
    assert!(attachments[0]["id"].is_string());
}

#[tokio::test]
async fn anything_the_agents_cannot_take_inline_is_stored_as_a_file() {
    let server = spawn_test_server(None).await;
    for (media_type, requested, stored) in [
        ("text/plain", None, "file"),
        ("image/svg+xml", None, "file"),
        ("image/heic", None, "file"),
        ("image/heic", Some("image"), "file"),
        ("image/png", Some("file"), "file"),
        ("image/webp", None, "image"),
    ] {
        let mut item = small_image();
        item["mediaType"] = json!(media_type);
        if let Some(kind) = requested {
            item["kind"] = json!(kind);
        }
        let res = post_attachments(&server, "c1", json!({ "attachments": [item] })).await;
        assert_eq!(res.status(), StatusCode::OK);
        let body: Value = res.json().await.unwrap();
        assert_eq!(
            body["data"]["attachments"][0]["kind"], stored,
            "{media_type} {requested:?}"
        );
    }
}

#[tokio::test]
async fn get_returns_404_when_attachment_does_not_exist() {
    let server = spawn_test_server(None).await;
    let res = reqwest::get(server.http_url("/api/chats/c1/attachments/missing"))
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    let body: Value = res.json().await.unwrap();
    assert_eq!(
        body,
        json!({ "success": false, "error": "Attachment not found" })
    );
}

#[tokio::test]
async fn get_returns_the_stored_attachment_in_the_envelope() {
    let server = spawn_test_server(None).await;
    let upload = post_attachments(&server, "c1", json!({ "attachments": [small_image()] })).await;
    let upload_body: Value = upload.json().await.unwrap();
    let id = upload_body["data"]["attachments"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let res = reqwest::get(server.http_url(&format!("/api/chats/c1/attachments/{id}")))
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["success"], true);
    assert_eq!(body["data"]["name"], "a.png");
    assert_eq!(body["data"]["mediaType"], "image/png");
}

/// Intentional change: a chat id that is not a safe path segment used to fall
/// through to the opaque 500; it is the request that is wrong, so it is a 400
/// naming the id.
#[tokio::test]
async fn returns_400_when_the_chat_id_is_not_a_safe_path_segment() {
    let server = spawn_test_server(None).await;
    let resp = post_attachments(&server, "bad.id", json!({ "attachments": [small_image()] })).await;
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    let body: Value = resp.json().await.unwrap();
    assert_eq!(
        body,
        json!({ "success": false, "error": "Invalid chatId path segment: \"bad.id\"" })
    );
}

#[tokio::test]
async fn a_session_keeps_its_files_when_it_is_archived_and_restored() {
    let server = spawn_test_server(None).await;
    let chat = server
        .ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/archived-files", None)?;
            db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })
        })
        .await
        .unwrap()
        .id;
    let res = post_attachments(&server, &chat, json!({ "attachments": [small_image()] })).await;
    let body: Value = res.json().await.unwrap();
    let id = body["data"]["attachments"][0]["id"].as_str().unwrap();

    for action in ["archive", "unarchive"] {
        let res = reqwest::Client::new()
            .post(server.http_url(&format!("/api/chats/{chat}/{action}")))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{action}");
        let file = reqwest::get(server.http_url(&format!("/api/chats/{chat}/attachments/{id}")))
            .await
            .unwrap();
        assert_eq!(file.status(), StatusCode::OK, "after {action}");
        assert_eq!(
            file.json::<Value>().await.unwrap()["data"]["data"],
            SMALL_IMAGE_DATA
        );
    }
}

#[tokio::test]
async fn removes_an_uploaded_file_unless_a_message_took_it() {
    let server = spawn_test_server(None).await;
    let body = json!({ "attachments": [small_image(), small_image()] });
    let res = post_attachments(&server, "c1", body).await;
    let body: Value = res.json().await.unwrap();
    let saved = body["data"]["attachments"].as_array().unwrap();
    let [unsent, sent] = [0, 1].map(|i| saved[i]["id"].as_str().unwrap().to_owned());
    let copy = saved[0]["materializedPath"].as_str().unwrap();
    let store = &server.ctx.services.attachments;
    store.mark_sent("c1", std::slice::from_ref(&sent)).await;

    for (id, status, left) in [
        (unsent.as_str(), StatusCode::OK, StatusCode::NOT_FOUND),
        (unsent.as_str(), StatusCode::OK, StatusCode::NOT_FOUND),
        (sent.as_str(), StatusCode::CONFLICT, StatusCode::OK),
    ] {
        let url = server.http_url(&format!("/api/chats/c1/attachments/{id}"));
        let removed = reqwest::Client::new().delete(&url).send().await.unwrap();
        assert_eq!(removed.status(), status);
        assert_eq!(reqwest::get(url).await.unwrap().status(), left);
    }
    assert!(!std::path::Path::new(copy).exists());
}
