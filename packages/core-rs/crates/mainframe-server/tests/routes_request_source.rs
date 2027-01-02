//! Which requests reach the HTTP routes, by their `Origin`, `Host` and body type.
//! Each first-party client is a row, with the headers it really sends.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use crate::support::{TestServer, TestServerOptions, spawn_test_server, spawn_test_server_with};
use reqwest::{Client, Method, RequestBuilder, StatusCode};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[path = "routes_request_source/project_routes.rs"]
mod project_routes;

const SECRET: &str = "test-secret-key-at-least-32-chars-long!!";
const TUNNEL: &[(&str, &str)] = &[
    ("Host", "studio.example.com"),
    ("X-Forwarded-For", "203.0.113.9"),
];

fn with_headers(mut request: RequestBuilder, headers: &[(&str, &str)]) -> RequestBuilder {
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    request
}

async fn send(
    server: &TestServer,
    method: Method,
    path: &str,
    headers: &[(&str, &str)],
    body: Option<Value>,
) -> StatusCode {
    let mut request = Client::new().request(method, server.http_url(path));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = with_headers(request, headers).send().await.unwrap();
    response.status()
}

/// The page that a browser lets read the answer.
async fn reader(server: &TestServer, headers: &[(&str, &str)]) -> Option<String> {
    let request = Client::new().get(server.http_url("/api/projects"));
    let response = with_headers(request, headers).send().await.unwrap();
    let reader = response.headers().get("access-control-allow-origin")?;
    Some(reader.to_str().unwrap().to_owned())
}

/// The client gets the answer, and so does its page if it has one.
async fn assert_readable(server: &TestServer, client: &str, headers: &[(&str, &str)]) {
    let read = send(server, Method::GET, "/api/projects", headers, None).await;
    assert_eq!(read, StatusCode::OK, "{client}");
    let page = headers.iter().find(|(name, _)| *name == "Origin");
    let page = page.map(|(_, origin)| (*origin).to_owned());
    assert_eq!(reader(server, headers).await, page, "{client}");
}

async fn projects(server: &TestServer) -> Vec<Value> {
    let response = reqwest::get(server.http_url("/api/projects")).await;
    let body: Value = response.unwrap().json().await.unwrap();
    body["data"].as_array().unwrap().clone()
}

#[tokio::test]
async fn every_client_reads_and_writes() {
    let server = spawn_test_server_with(TestServerOptions {
        auth_secret: Some(SECRET.into()),
        development_origins: "http://localhost:5174",
        ..TestServerOptions::default()
    })
    .await;
    let token = server.register_device_token(SECRET, "phone").await;
    let bearer = format!("Bearer {token}");
    let device = ("Authorization", bearer.as_str());
    let through_tunnel = |extra: &[(&'static str, &'static str)]| {
        let headers = TUNNEL.iter().chain(extra).copied();
        headers.chain([device]).collect::<Vec<_>>()
    };
    for (client, headers) in [
        ("CLI, hooks and scripts", vec![]),
        ("localhost by name", vec![("Host", "localhost:31415")]),
        ("localhost by IPv6 address", vec![("Host", "[::1]:31415")]),
        ("project workspace's gateway", vec![("Host", "localhost")]),
        (
            "desktop app on a worker over SSH",
            vec![
                ("Host", "127.0.0.1:52011"),
                ("Origin", "tauri://localhost"),
                device,
            ],
        ),
        ("desktop app", vec![("Origin", "tauri://localhost")]),
        (
            "named dev server",
            vec![("Origin", "http://localhost:5174")],
        ),
        ("phone", through_tunnel(&[])),
        (
            "transcript page on the phone",
            through_tunnel(&[("Origin", "http://127.0.0.1:39827")]),
        ),
        (
            "desktop app on a paired daemon",
            through_tunnel(&[("Origin", "tauri://localhost")]),
        ),
    ] {
        assert_readable(&server, client, &headers).await;
        let state = Some(json!({ "state": "active" }));
        let route = "/api/device/activity";
        let write = send(&server, Method::POST, route, &headers, state).await;
        assert_eq!(write, StatusCode::OK, "{client}");
        project_routes::assert_reached(&server, client, &headers).await;
    }
}

#[tokio::test]
async fn a_strict_worker_asks_token_pages_for_their_token() {
    let server = spawn_test_server_with(TestServerOptions {
        auth_secret: Some(SECRET.into()),
        strict_auth: true,
        ..TestServerOptions::default()
    })
    .await;
    let token = server.register_device_token(SECRET, "phone").await;
    let bearer = format!("Bearer {token}");
    let device = ("Authorization", bearer.as_str());
    for (page, with_token, without) in [
        (
            "http://127.0.0.1:39827",
            StatusCode::OK,
            StatusCode::UNAUTHORIZED,
        ),
        (
            "http://tauri.localhost",
            StatusCode::OK,
            StatusCode::UNAUTHORIZED,
        ),
        (
            "http://localhost:3000",
            StatusCode::FORBIDDEN,
            StatusCode::FORBIDDEN,
        ),
    ] {
        let origin = ("Origin", page);
        let path = "/api/projects";
        let read = send(&server, Method::GET, path, &[origin, device], None).await;
        assert_eq!(read, with_token, "{page}");
        let read = send(&server, Method::GET, path, &[origin], None).await;
        assert_eq!(read, without, "{page}");
    }
}

#[tokio::test]
async fn requests_from_elsewhere_are_refused_before_the_route_runs() {
    let server = spawn_test_server(Some(SECRET.into())).await;
    let dir = tempfile::tempdir().unwrap();
    for headers in [
        &[("Origin", "https://site.example")][..],
        &[("Origin", "http://localhost:3000")],
        &[("Origin", "http://127.0.0.1:3000")],
        &[("Origin", "http://127.0.0.1:39827")],
        &[("Origin", "http://localhost:3000"), TUNNEL[0], TUNNEL[1]],
        &[("Origin", "null")],
        &[("Origin", "https://site.example"), TUNNEL[0], TUNNEL[1]],
        &[("Host", "site.example")],
        &[("Host", "localhost.site.example")],
        &[("Host", "site.example"), ("Origin", "http://localhost")],
        &[("Host", "site.example"), ("X-Forwarded-For", "127.0.0.1")],
    ] {
        let body = Some(json!({ "path": dir.path() }));
        let write = send(&server, Method::POST, "/api/projects", headers, body).await;
        assert_eq!(write, StatusCode::FORBIDDEN, "{headers:?}");
        for path in ["/api/projects", "/health"] {
            let read = send(&server, Method::GET, path, headers, None).await;
            assert_eq!(read, StatusCode::FORBIDDEN, "{headers:?} {path}");
        }
        project_routes::assert_refused(&server, headers).await;
    }
    assert_eq!(projects(&server).await, Vec::<Value>::new());
}

#[tokio::test]
async fn a_body_must_be_declared_as_json() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let body = json!({ "path": dir.path() }).to_string();
    let post = |path: &str, content_type: Option<&str>| {
        let request = Client::new().post(server.http_url(path)).body(body.clone());
        match content_type {
            Some(kind) => request.header("Content-Type", kind),
            None => request,
        }
    };
    for kind in [
        None,
        Some("text/plain;charset=UTF-8"),
        Some("application/x-www-form-urlencoded"),
    ] {
        for path in ["/api/projects", "/api/chats", "/api/tunnel/start"] {
            let response = post(path, kind).send().await.unwrap();
            let status = response.status();
            assert_eq!(
                status,
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "{path} {kind:?}"
            );
            let answer: Value = response.json().await.unwrap();
            let error = "Expected Content-Type: application/json";
            assert_eq!(answer, json!({ "success": false, "error": error }));
        }
    }
    assert_eq!(projects(&server).await, Vec::<Value>::new());

    let declared = post("/api/projects", Some("Application/JSON; charset=utf-8"));
    assert_eq!(declared.send().await.unwrap().status(), StatusCode::OK);
    assert_eq!(projects(&server).await.len(), 1);
}

#[tokio::test]
async fn a_request_without_a_body_needs_no_content_type() {
    let server = spawn_test_server(Some(SECRET.into())).await;
    let pair = send(&server, Method::POST, "/api/auth/pair", &[], None).await;
    assert_eq!(pair, StatusCode::OK);

    let mut stream = tokio::net::TcpStream::connect(server.addr).await.unwrap();
    let request = format!(
        "POST /api/auth/pair HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\
         Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
        server.addr
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    assert!(answer.starts_with("HTTP/1.1 200"), "{answer}");
}

#[tokio::test]
async fn webhook_senders_keep_their_own_origin_host_and_content_type() {
    let server = spawn_test_server(Some(SECRET.into())).await;
    let post = Client::new()
        .post(server.http_url("/api/automation-webhooks/hook-1"))
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body("payload=1");
    let headers = [
        ("Host", "hooks.example.com"),
        ("Origin", "https://sender.example"),
    ];
    let response = with_headers(post, &headers).send().await.unwrap();
    // This harness has no automations engine, so 503 is the route's own answer.
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn a_sandboxed_artifact_page_loads_its_own_files() {
    let server = spawn_test_server(Some(SECRET.into())).await;
    let files = server.ctx.core.data_dir.join("artifact-cache/abc/1");
    std::fs::create_dir_all(&files).unwrap();
    std::fs::write(files.join("data.json"), "{}").unwrap();
    let origin = [("Origin", "null")];
    let path = "/api/artifact-preview/abc/1/data.json";
    let own = send(&server, Method::GET, path, &origin, None).await;
    assert_eq!(own, StatusCode::OK);
    let other = send(&server, Method::GET, "/api/projects", &origin, None).await;
    assert_eq!(other, StatusCode::FORBIDDEN);
}
