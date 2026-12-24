//! Integration tests for `routes/device.rs` — POST /api/device/activity. These
//! pin the contract (200 on a valid state enum, 400 otherwise) and confirm the
//! push service sees the transition.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use mainframe_services::push::{PushMessage, PushPriority};
use reqwest::StatusCode;
use serde_json::json;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use support::spawn_test_server;

#[tokio::test]
async fn activity_active_returns_200() {
    let server = spawn_test_server(None).await;
    let resp = reqwest::Client::new()
        .post(server.http_url("/api/device/activity"))
        .json(&json!({ "state": "active" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body, json!({ "success": true }));
}

#[tokio::test]
async fn activity_idle_returns_200() {
    let server = spawn_test_server(None).await;
    let resp = reqwest::Client::new()
        .post(server.http_url("/api/device/activity"))
        .json(&json!({ "state": "idle" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}

#[tokio::test]
async fn activity_rejects_invalid_state() {
    let server = spawn_test_server(None).await;
    let resp = reqwest::Client::new()
        .post(server.http_url("/api/device/activity"))
        .json(&json!({ "state": "sleeping" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body["success"], false);
}

/// A push held for the user asks whether it is still wanted once it is let go.
#[tokio::test]
async fn a_laptop_going_idle_leaves_the_computer_someone_sits_at_active() {
    const SECRET: &str = "test-secret-key-at-least-32-chars-long!!";
    let server = spawn_test_server(Some(SECRET.into())).await;
    let laptop = server.register_device_token(SECRET, "laptop").await;
    let report = async |token: Option<&str>, state: &str| {
        let mut request = reqwest::Client::new()
            .post(server.http_url("/api/device/activity"))
            .json(&json!({ "state": state }));
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        assert_eq!(request.send().await.unwrap().status(), StatusCode::OK);
    };
    report(Some(&laptop), "active").await;
    report(None, "active").await;
    let released = Arc::new(AtomicBool::new(false));
    let asked = released.clone();
    let message = PushMessage {
        title: "Approve".into(),
        body: "Approve".into(),
        data: json!({}),
        priority: PushPriority::High,
    };
    let still_waiting = Box::new(move || {
        asked.store(true, Ordering::SeqCst);
        false
    });
    let push = &server.ctx.services.push;
    push.send_push_while_waiting(message, still_waiting).await;

    report(Some(&laptop), "idle").await;
    tokio::task::yield_now().await;
    assert!(!released.load(Ordering::SeqCst), "someone is still here");

    report(None, "idle").await;
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(5),
        std::time::Duration::from_millis(5),
        async || released.load(Ordering::SeqCst),
    )
    .await
    .unwrap();
}
