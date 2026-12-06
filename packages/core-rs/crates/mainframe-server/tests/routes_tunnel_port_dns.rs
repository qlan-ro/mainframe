//! `POST /api/tunnel/ports/verify` re-checks a port tunnel's DNS (the Retry
//! after a timed-out check) and `GET /api/tunnel/ports` reports the outcome.
//! The harness's stub `cloudflared` never opens a real tunnel, and its DNS
//! resolves at once; the timeout-then-recovery path is covered by the
//! registry's own tests with scripted DNS.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::{TestServer, TestServerOptions, TunnelStub, spawn_test_server_with};

async fn tunnel_server() -> TestServer {
    spawn_test_server_with(TestServerOptions {
        auth_secret: None,
        tunnel: Some(TunnelStub::Counting),
        port: 31415,
        ..TestServerOptions::default()
    })
    .await
}

async fn post(server: &TestServer, path: &str, body: Value) -> (StatusCode, Value) {
    let res = reqwest::Client::new()
        .post(server.http_url(path))
        .json(&body)
        .send()
        .await
        .unwrap();
    let status = res.status();
    (status, res.json().await.unwrap())
}

#[tokio::test]
async fn verify_rechecks_a_ready_tunnel_and_the_list_reports_it() {
    let server = tunnel_server().await;
    let chat_id = server
        .ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/port-tunnel-dns", Some("p"))?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    let (status, _) = post(
        &server,
        "/api/tunnel/ports/start",
        json!({ "port": 5173, "chatId": chat_id }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = post(&server, "/api/tunnel/ports/verify", json!({ "port": 5173 })).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["data"],
        json!({ "dnsVerified": true, "url": "https://abc-def1.trycloudflare.com" })
    );
    let list: Value = reqwest::get(server.http_url("/api/tunnel/ports"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(list["data"]["tunnels"][0]["dnsVerified"], true);
}

#[tokio::test]
async fn verify_without_a_tunnel_is_not_found() {
    let server = tunnel_server().await;

    let (status, body) = post(&server, "/api/tunnel/ports/verify", json!({ "port": 5173 })).await;

    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "No ready tunnel on that port");
}
