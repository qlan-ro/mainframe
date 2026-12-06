//! `/api/tunnel/ports/start` keeps an HTTPS dev server's scheme: a remote
//! `https://localhost:8443` is never forwarded to a plain HTTP origin. The
//! harness drives a stub `cloudflared` that records its arguments.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::tunnel_stub::UNTRUSTED_HTTPS_PORT;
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

async fn seed_chat(server: &TestServer) -> String {
    server
        .ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/port-tunnel-scheme", Some("p"))?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })?;
            Ok(chat.id)
        })
        .await
        .unwrap()
}

async fn start(server: &TestServer, body: Value) -> (StatusCode, Value) {
    let res = reqwest::Client::new()
        .post(server.http_url("/api/tunnel/ports/start"))
        .json(&body)
        .send()
        .await
        .unwrap();
    let status = res.status();
    (status, res.json().await.unwrap())
}

#[tokio::test]
async fn an_https_origin_is_forwarded_over_https() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;

    let (status, body) = start(
        &server,
        json!({ "port": 8443, "chatId": chat_id, "scheme": "https" }),
    )
    .await;

    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["scheme"], "https");
    assert_eq!(
        server.tunnel_spawn_args(),
        vec!["tunnel --url https://localhost:8443".to_string()],
        "cloudflared keeps checking the origin's certificate"
    );

    let list: Value = reqwest::get(server.http_url("/api/tunnel/ports"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(list["data"]["httpsOrigins"], true);
    assert_eq!(list["data"]["tunnels"][0]["scheme"], "https");
}

#[tokio::test]
async fn joining_a_plain_http_tunnel_with_an_https_url_is_refused() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;
    let (status, _) = start(&server, json!({ "port": 8443, "chatId": chat_id })).await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = start(
        &server,
        json!({ "port": 8443, "chatId": chat_id, "scheme": "https" }),
    )
    .await;

    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        body["error"],
        "Port 8443 is already tunnelled over HTTP; stop that tunnel to open it over HTTPS"
    );
    assert_eq!(server.tunnel_spawn_count(), 1);
}

#[tokio::test]
async fn an_unknown_scheme_is_rejected_before_launch() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;

    let (status, body) = start(
        &server,
        json!({ "port": 8443, "chatId": chat_id, "scheme": "ftp" }),
    )
    .await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "Invalid scheme");
    assert_eq!(server.tunnel_spawn_count(), 0);
}

#[tokio::test]
async fn an_https_origin_without_a_trusted_certificate_is_refused_before_launch() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;

    let (status, body) = start(
        &server,
        json!({ "port": UNTRUSTED_HTTPS_PORT, "chatId": chat_id, "scheme": "https" }),
    )
    .await;

    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body["error"], "The dev server on port 9443 is self-signed");
    assert_eq!(server.tunnel_spawn_count(), 0, "nothing was launched");
}
