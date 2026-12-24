//! Another login can reach a workspace daemon's loopback port, but not use it.

use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;

use mainframe_db::DatabaseManager;
use mainframe_runtime::auth::gateway_key::{GATEWAY_KEY_HEADER, GatewayKey};
use mainframe_server::build_app;
use mainframe_server::ctx::AppCtx;
use mainframe_server::db::Db;
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::support::WsClient;

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const WRONG: &str = "1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

async fn spawn_workspace() -> (SocketAddr, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let ctx = AppCtx::test_builder(db, dir.path().to_path_buf())
        .auth_secret(Some("workspace-secret-at-least-32-chars".into()))
        .personal_worker(false)
        .gateway_key(Some(GatewayKey::parse(KEY).unwrap()))
        .build()
        .unwrap();
    let app = build_app(Arc::new(ctx)).into_make_service_with_connect_info::<SocketAddr>();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await });
    (addr, dir)
}

const ROUTES: [(&str, &str); 12] = [
    ("GET", "/api/chats"),
    ("GET", "/api/projects"),
    ("POST", "/api/chats/c1/messages"),
    ("OPTIONS", "/api/chats"),
    ("GET", "/api/auth/status"),
    ("POST", "/api/auth/confirm"),
    ("POST", "/api/auth/pair"),
    ("POST", "/api/automation-webhooks/hook"),
    ("PUT", "/api/projects/p1/continuations/m1/bundle"),
    ("POST", "/mcp/external"),
    ("POST", "/shared-bot/messages"),
    ("GET", "/anything-else"),
];

#[tokio::test]
async fn a_direct_loopback_caller_is_refused_on_every_http_route() {
    let (addr, _dir) = spawn_workspace().await;
    let client = reqwest::Client::new();
    for (method, path) in ROUTES {
        for key in [None, Some(WRONG), Some("")] {
            let method = Method::from_bytes(method.as_bytes()).unwrap();
            let mut request = client.request(method, format!("http://{addr}{path}"));
            if let Some(key) = key {
                request = request.header(GATEWAY_KEY_HEADER, key);
            }
            let response = request.send().await.unwrap();
            assert_eq!(
                response.status(),
                StatusCode::UNAUTHORIZED,
                "{path} {key:?}"
            );
        }
    }
}

#[tokio::test]
async fn a_direct_loopback_caller_cannot_open_any_socket() {
    let (addr, _dir) = spawn_workspace().await;
    for path in ["/", "/lsp/p1/rust", "/acp/claude"] {
        for headers in [vec![], vec![(GATEWAY_KEY_HEADER, WRONG)]] {
            let refused = WsClient::connect_with(addr, path, None, &headers).await;
            assert_eq!(refused.err(), Some(401), "{path} {headers:?}");
        }
    }
}

#[tokio::test]
async fn the_gateway_reaches_http_and_socket_routes_with_the_key() {
    let (addr, _dir) = spawn_workspace().await;
    let response = reqwest::Client::new()
        .get(format!("http://{addr}/api/projects"))
        .header(GATEWAY_KEY_HEADER, KEY)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let key = [(GATEWAY_KEY_HEADER, KEY)];
    assert!(WsClient::connect_with(addr, "/", None, &key).await.is_ok());
}

#[tokio::test]
async fn health_without_the_key_says_only_that_the_daemon_is_up() {
    let (addr, _dir) = spawn_workspace().await;
    let url = format!("http://{addr}/health");
    let bare: Value = reqwest::get(&url).await.unwrap().json().await.unwrap();
    assert_eq!(bare, json!({ "status": "ok" }));
    let request = reqwest::Client::new().get(&url);
    let full = request.header(GATEWAY_KEY_HEADER, KEY).send().await;
    let full: Value = full.unwrap().json().await.unwrap();
    assert!(full["pid"].is_number(), "{full}");
}

#[tokio::test]
async fn the_daemons_own_agents_still_need_their_mcp_token() {
    let (addr, _dir) = spawn_workspace().await;
    let request = reqwest::Client::new().post(format!("http://{addr}/mcp"));
    let response = request.json(&json!({})).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert!(response.headers().contains_key("www-authenticate"));
}
