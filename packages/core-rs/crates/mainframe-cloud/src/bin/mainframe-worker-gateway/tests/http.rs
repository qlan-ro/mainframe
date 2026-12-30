use std::time::Duration;

use mainframe_runtime::auth::gateway_key::GATEWAY_KEY_HEADER;
use mainframe_runtime::test_support::poll_until;
use reqwest::{Client, Method, StatusCode};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::{DAEMON_KEY, Harness, TICKET, harness};

const FORBIDDEN_HEADERS: [&str; 7] = [
    "authorization",
    "cookie",
    "origin",
    "x-forwarded-for",
    "x-forwarded-email",
    "x-mainframe-user",
    "cf-access-jwt-assertion",
];

#[tokio::test]
async fn forwards_project_requests_without_credentials_or_identity() {
    let h = harness().await;
    let response = Client::new()
        .post(format!(
            "{}/api/chats/c1/messages?token=leak&limit=5",
            h.url
        ))
        .bearer_auth(TICKET)
        .header("cookie", "session=abc")
        .header("origin", "tauri://localhost")
        .header(GATEWAY_KEY_HEADER, "forged")
        .header("x-forwarded-for", "203.0.113.7")
        .header("x-forwarded-email", "james@example.com")
        .header("x-mainframe-user", "james")
        .header("cf-access-jwt-assertion", "jwt")
        .json(&json!({ "content": "hello" }))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let headers = response.headers();
    assert_eq!(headers["access-control-allow-origin"], "tauri://localhost");
    assert!(headers.get("set-cookie").is_none());
    assert!(headers.get("x-daemon-internal").is_none());
    assert_eq!(
        response.json::<Value>().await.unwrap(),
        json!({ "ok": true })
    );

    let seen = h.daemon_requests();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0]["path"], "/api/chats/c1/messages");
    assert_eq!(seen[0]["query"], "limit=5");
    let forwarded = seen[0]["headers"].as_object().unwrap();
    assert_eq!(forwarded[GATEWAY_KEY_HEADER], DAEMON_KEY);
    for name in FORBIDDEN_HEADERS {
        assert!(!forwarded.contains_key(name), "{name} reached the daemon");
    }
    assert!(!seen[0].to_string().contains(TICKET));
    let checks = h.cloud.lock().unwrap().checks.clone();
    assert_eq!(
        checks,
        vec![json!({
            "ticket": TICKET,
            "projectId": "project_1",
            "workerId": "worker_1",
            "workspaceId": "workspace_1",
        })]
    );
}

async fn status(
    h: &Harness,
    method: Method,
    path: &str,
    ticket: Option<&str>,
    origin: Option<&str>,
) -> StatusCode {
    let mut request = Client::new().request(method, format!("{}{path}", h.url));
    if let Some(ticket) = ticket {
        request = request.bearer_auth(ticket);
    }
    if let Some(origin) = origin {
        request = request.header("origin", origin);
    }
    request.send().await.unwrap().status()
}

/// Name, method, path, ticket, origin and expected status.
type Refusal = (
    &'static str,
    &'static str,
    &'static str,
    Option<&'static str>,
    Option<&'static str>,
    u16,
);

#[rustfmt::skip]
const REFUSED: [Refusal; 6] = [
    ("no ticket", "GET", "/api/chats", None, None, 401),
    ("unknown ticket", "GET", "/api/chats", Some("other"), None, 401),
    ("malformed ticket", "GET", "/api/chats", Some("a b"), None, 401),
    ("pairing", "POST", "/api/auth/pair", Some(TICKET), None, 404),
    ("external mcp", "GET", "/api/external-mcp/clients", Some(TICKET), None, 404),
    ("foreign origin", "GET", "/api/chats", Some(TICKET), Some("https://evil.example"), 403),
];

#[tokio::test]
async fn refuses_without_reaching_the_daemon() {
    let h = harness().await;
    let query = format!("/api/chats?token={TICKET}");
    let status_from_query = status(&h, Method::GET, &query, None, None).await;
    assert_eq!(status_from_query, StatusCode::UNAUTHORIZED);
    for (name, method, path, ticket, origin, want) in REFUSED {
        let method = Method::from_bytes(method.as_bytes()).unwrap();
        let got = status(&h, method, path, ticket, origin).await;
        assert_eq!(got.as_u16(), want, "{name}");
    }
    h.cloud.lock().unwrap().broken = true;
    let unavailable = status(&h, Method::GET, "/api/chats", Some(TICKET), None).await;
    assert_eq!(unavailable, StatusCode::SERVICE_UNAVAILABLE);
    assert!(h.daemon_requests().is_empty());
}

#[tokio::test]
async fn checks_access_again_on_every_request() {
    let h = harness().await;
    let first = status(&h, Method::GET, "/api/projects", Some(TICKET), None).await;
    assert_eq!(first, StatusCode::OK);
    h.revoke();
    let second = status(&h, Method::GET, "/api/projects", Some(TICKET), None).await;
    assert_eq!(second, StatusCode::UNAUTHORIZED);
    assert_eq!(h.daemon_requests().len(), 1);
}

#[tokio::test]
async fn ends_a_long_response_once_access_ends() {
    let h = harness().await;
    let mut response = Client::new()
        .get(format!("{}/api/chats/stream", h.url))
        .bearer_auth(TICKET)
        .send()
        .await
        .unwrap();
    assert!(response.chunk().await.unwrap().is_some());
    h.revoke();
    let ended = tokio::time::timeout(Duration::from_secs(3), async {
        while let Ok(Some(_)) = response.chunk().await {}
    })
    .await;
    assert!(ended.is_ok(), "the stream outlived its access");
}

#[tokio::test]
async fn a_request_ends_with_its_access_while_it_is_sent_and_while_it_waits_for_an_answer() {
    let upload = "PUT /api/projects/p1/continuations/move_1/bundle";
    for (request, length, sent) in [(upload, 8, "half"), ("GET /api/chats/silent", 0, "")] {
        let h = harness().await;
        let mut stream = TcpStream::connect(h.address).await.unwrap();
        let head = format!(
            "{request} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {TICKET}\r\nContent-Length: {length}\r\n\r\n{sent}",
            h.address,
        );
        stream.write_all(head.as_bytes()).await.unwrap();
        let admitted = async || !h.cloud.lock().unwrap().checks.is_empty();
        let (wait, step) = (Duration::from_secs(5), Duration::from_millis(5));
        poll_until(wait, step, admitted).await.unwrap();
        h.revoke();
        let mut status = [0_u8; 12];
        let answered = tokio::time::timeout(wait, stream.read_exact(&mut status)).await;
        assert!(answered.is_ok(), "{request} outlived its access");
        assert_eq!(&status, b"HTTP/1.1 401", "{request}");
    }
}

#[tokio::test]
async fn exposes_truncated_background_task_output_to_the_browser() {
    let h = harness().await;
    let response = Client::new()
        .get(format!(
            "{}/api/chats/c1/background-tasks/task/output",
            h.url
        ))
        .bearer_auth(TICKET)
        .header("origin", "tauri://localhost")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["x-output-truncated"], "true");
    assert_eq!(
        response.headers()["access-control-expose-headers"],
        "X-Output-Truncated"
    );
}

#[tokio::test]
async fn only_a_moved_sessions_files_may_pass_the_ordinary_body_limit() {
    let h = harness().await;
    let files = "/api/projects/p1/continuations/move_1/bundle";
    let megabyte = 1024 * 1024;
    let accepted = Client::new()
        .put(format!("{}{files}", h.url))
        .bearer_auth(TICKET)
        .body(vec![0_u8; 31 * megabyte]);
    assert_eq!(accepted.send().await.unwrap().status(), StatusCode::OK);
    // Announced only: the refusal comes first and closes the connection under a body still being sent.
    for (path, megabytes) in [(files, 52), ("/api/projects/p1/continuations/stage", 31)] {
        let mut stream = TcpStream::connect(h.address).await.unwrap();
        let head = format!(
            "PUT {path} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {TICKET}\r\nContent-Length: {}\r\n\r\n",
            h.address,
            megabytes * megabyte
        );
        stream.write_all(head.as_bytes()).await.unwrap();
        let mut status = [0_u8; 12];
        stream.read_exact(&mut status).await.unwrap();
        assert_eq!(&status, b"HTTP/1.1 413", "{path} {megabytes}");
    }
    let refused = Client::new().put(format!("{}{files}", h.url)).send().await;
    assert_eq!(refused.unwrap().status(), StatusCode::UNAUTHORIZED);
}
