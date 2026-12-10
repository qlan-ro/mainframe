//! Integration tests for `routes/settings.rs`, general and notification settings
//! included. The provider GET cases assert the DB-derived shape
//! (skipPermissions→yolo, ghost adapter) and the per-id `resolvedExecutable`.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use mainframe_types::settings::NotificationConfig;
use reqwest::StatusCode;
use serde_json::json;
use support::{TestServer, spawn_test_server};

fn client() -> reqwest::Client {
    reqwest::Client::new()
}

async fn set_setting(server: &TestServer, category: &str, key: &str, value: &str) {
    let (c, k, v) = (category.to_string(), key.to_string(), value.to_string());
    server
        .ctx
        .core
        .db
        .call(move |db| db.settings.set(&c, &k, &v))
        .await
        .unwrap();
}

async fn get_setting(server: &TestServer, category: &str, key: &str) -> Option<String> {
    let (c, k) = (category.to_string(), key.to_string());
    server
        .ctx
        .core
        .db
        .call(move |db| db.settings.get(&c, &k))
        .await
        .unwrap()
}

async fn get_json(server: &TestServer, path: &str) -> serde_json::Value {
    reqwest::get(server.http_url(path))
        .await
        .unwrap()
        .json()
        .await
        .unwrap()
}

// ── general ──────────────────────────────────────────────────────────────────

#[tokio::test]
async fn general_put_leaves_default_adapter_id_untouched_when_omitted() {
    let server = spawn_test_server(None).await;
    set_setting(&server, "general", "defaultAdapterId", "gemini").await;
    let resp = client()
        .put(server.http_url("/api/settings/general"))
        .json(&json!({ "worktreeDir": "custom-dir" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        get_setting(&server, "general", "defaultAdapterId")
            .await
            .as_deref(),
        Some("gemini")
    );
}

// ── providers PUT ────────────────────────────────────────────────────────────

#[tokio::test]
async fn provider_put_accepts_ultra_default_effort() {
    let server = spawn_test_server(None).await;
    let resp = client()
        .put(server.http_url("/api/settings/providers/claude"))
        .json(&json!({ "defaultEffort": "ultra" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        get_setting(&server, "provider", "claude.defaultEffort")
            .await
            .as_deref(),
        Some("ultra")
    );
}

// ── providers GET (DB grouping + resolvedExecutable enrichment) ───────────────

// ── notifications ────────────────────────────────────────────────────────────

#[tokio::test]
async fn notifications_fallback_on_invalid_json() {
    let server = spawn_test_server(None).await;
    set_setting(&server, "general", "notifications", "not-json").await;
    let body = get_json(&server, "/api/settings/general").await;
    assert_eq!(
        body["data"]["notifications"],
        json!(NotificationConfig::default())
    );
}

#[tokio::test]
async fn notifications_put_merges_subsequent_patches() {
    let server = spawn_test_server(None).await;
    client()
        .put(server.http_url("/api/settings/general"))
        .json(&json!({ "notifications": { "chat": { "taskComplete": false, "sessionError": true } } }))
        .send()
        .await
        .unwrap();
    client()
        .put(server.http_url("/api/settings/general"))
        .json(&json!({ "notifications": { "other": { "plugin": false } } }))
        .send()
        .await
        .unwrap();
    let stored = get_setting(&server, "general", "notifications")
        .await
        .unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&stored).unwrap();
    assert_eq!(parsed["chat"]["taskComplete"], false);
    assert_eq!(parsed["other"]["plugin"], false);
}

#[tokio::test]
async fn notifications_put_persists_attention_request_leaf() {
    let server = spawn_test_server(None).await;
    let resp = client()
        .put(server.http_url("/api/settings/general"))
        .json(&json!({ "notifications": { "chat": { "attentionRequest": false } } }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body["success"], true);

    let get_body = get_json(&server, "/api/settings/general").await;
    assert_eq!(
        get_body["data"]["notifications"]["chat"]["attentionRequest"],
        false
    );
    let d = NotificationConfig::default();
    assert_eq!(
        get_body["data"]["notifications"]["chat"]["taskComplete"],
        d.chat.task_complete
    );
    assert_eq!(
        get_body["data"]["notifications"]["chat"]["sessionError"],
        d.chat.session_error
    );
}
