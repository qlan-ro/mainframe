#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use crate::support::{TestServer, spawn_test_server};
use reqwest::{Client, Response, StatusCode};
use serde_json::{Value, json};
use std::fs;

const API: &str = "/api/workspace-html";

async fn post(server: &TestServer, request: &Value) -> Response {
    Client::new()
        .post(server.http_url(API))
        .json(request)
        .send()
        .await
        .unwrap()
}

async fn data(response: Response) -> Value {
    assert_eq!(response.status(), StatusCode::OK);
    let mut body = response.json::<Value>().await.unwrap();
    assert_eq!(body["success"], true);
    body["data"].take()
}

async fn redeem(server: &TestServer, grant: &Value) -> Response {
    let path = format!("{API}/{}", grant["documentId"].as_str().unwrap());
    Client::new()
        .post(server.http_url(&path))
        .json(&json!({"ticket":grant["ticket"]}))
        .send()
        .await
        .unwrap()
}

#[tokio::test]
async fn static_preview_preserves_report_and_source() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let id = server.create_project(dir.path().to_str().unwrap()).await;
    let html = "<h1>Report</h1><script>alert(1)</script><img src='ok.png'>";
    let name = r"literal\report.HTm";
    fs::write(dir.path().join(name), html).unwrap();
    fs::write(dir.path().join("ok.png"), b"\x89PNG\r\n\x1a\n").unwrap();
    let mut request = json!({"purpose":"source","path":name,"projectId":id});
    let source = data(post(&server, &request).await).await;
    assert_eq!(source["access"], "project");
    assert_eq!(
        source["absolutePath"],
        json!(dir.path().canonicalize().unwrap().join(name))
    );
    assert_eq!(source["content"], html);
    request["purpose"] = json!("preview");
    let grant = data(post(&server, &request).await).await;
    let response = redeem(&server, &grant).await;
    assert_eq!(response.status(), StatusCode::OK);
    let headers = response.headers();
    assert_eq!(headers["content-type"], "text/html; charset=utf-8");
    assert_eq!(headers["cache-control"], "no-store");
    assert_eq!(headers["referrer-policy"], "no-referrer");
    assert_eq!(headers["x-content-type-options"], "nosniff");
    assert!(
        headers["content-security-policy"]
            .to_str()
            .unwrap()
            .contains("sandbox")
    );
    let body = response.text().await.unwrap();
    assert!(body.contains("<h1>Report</h1>"));
    assert!(body.contains("data:image/png;base64,"));
    assert!(!body.contains("alert"));
    assert!(!body.contains(grant["ticket"].as_str().unwrap()));
}

async fn failure(response: Response, status: StatusCode) -> String {
    assert_eq!(response.status(), status);
    let value = response.json::<Value>().await.unwrap();
    assert_eq!(value["success"], false);
    assert!(value.get("data").is_none());
    value["error"].as_str().unwrap().into()
}

#[tokio::test]
async fn requires_valid_scoped_json() {
    let server = spawn_test_server(None).await;
    for request in [
        json!(["source", "/report.html"]),
        json!({"purpose":"preview","path":"report.html"}),
        json!({"purpose":"source","path":"/report.html","chatId":"chat","folder":"/"}),
        json!({"purpose":"source","path":"/report.html","projectId":"../project"}),
        json!({"purpose":"source","path":"/report.html","projectId":null}),
        json!({"purpose":"source","path":"/report.html","projectId":"p","chatId":" "}),
        json!({"purpose":"source","path":"/report.html","folder":"/"}),
        json!({"purpose":"source","path":"/report.html","projectId":"p","folder":null}),
        json!({"purpose":"source","path":"/report.html","extra":1}),
        json!({"purpose":"publish","path":"/report.html"}),
        json!({"purpose":"source","path":"/report.txt"}),
        json!({"purpose":"preview","path":"/bad\0.html"}),
        json!({"purpose":"preview","path":format!("/{}.html","a".repeat(4091))}),
    ] {
        failure(post(&server, &request).await, StatusCode::BAD_REQUEST).await;
    }
    let duplicate = Client::new()
        .post(server.http_url(API))
        .header("Content-Type", "application/json")
        .body(r#"{"purpose":"preview","purpose":"source","path":"/report.html"}"#)
        .send()
        .await
        .unwrap();
    failure(duplicate, StatusCode::BAD_REQUEST).await;
    let raw = Client::new()
        .post(server.http_url(API))
        .body("{}")
        .send()
        .await
        .unwrap();
    failure(raw, StatusCode::UNSUPPORTED_MEDIA_TYPE).await;
}

async fn fixture() -> (TestServer, tempfile::TempDir, Value) {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("report.html");
    fs::write(&path, "<p>report</p>").unwrap();
    let request = json!({"purpose":"preview","path":path});
    (server, dir, request)
}

#[tokio::test]
async fn only_one_matching_ticket_wins() {
    let (server, _dir, request) = fixture().await;
    let grant = data(post(&server, &request).await).await;
    let id = grant["documentId"].as_str().unwrap();
    let url = server.http_url(&format!("{API}/{id}"));
    for body in [
        json!([grant["ticket"]]),
        json!({}),
        json!({"ticket":grant["ticket"],"path":"other"}),
    ] {
        let response = Client::new().post(&url).json(&body).send().await.unwrap();
        failure(response, StatusCode::BAD_REQUEST).await;
    }
    let mut wrong = data(post(&server, &request).await).await;
    wrong["ticket"] = grant["ticket"].clone();
    failure(redeem(&server, &wrong).await, StatusCode::NOT_FOUND).await;
    let (one, two) = tokio::join!(redeem(&server, &grant), redeem(&server, &grant));
    let mut statuses = [one.status(), two.status()];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::OK, StatusCode::NOT_FOUND]);
    failure(redeem(&server, &grant).await, StatusCode::NOT_FOUND).await;
}

#[tokio::test]
async fn ticket_expires_at_sixty_seconds() {
    let (server, _dir, request) = fixture().await;
    let grant = data(post(&server, &request).await).await;
    tokio::time::pause();
    tokio::time::advance(std::time::Duration::from_secs(60)).await;
    failure(redeem(&server, &grant).await, StatusCode::NOT_FOUND).await;
}

#[tokio::test]
async fn preview_rechecks_file_identity_before_reading() {
    let (server, dir, request) = fixture().await;
    let grant = data(post(&server, &request).await).await;
    let path = dir.path().join("report.html");
    fs::write(&path, "updated").unwrap();
    failure(redeem(&server, &grant).await, StatusCode::CONFLICT).await;
    let grant = data(post(&server, &request).await).await;
    fs::rename(&path, dir.path().join("previous.html")).unwrap();
    fs::write(&path, "replacement").unwrap();
    failure(redeem(&server, &grant).await, StatusCode::CONFLICT).await;
    failure(redeem(&server, &grant).await, StatusCode::NOT_FOUND).await;
}

#[tokio::test]
async fn remote_requires_the_same_authenticated_device_even_behind_a_proxy() {
    let (local, _dir, request) = fixture().await;
    let secret = "workspace-html-test".repeat(2);
    let server = spawn_test_server(Some(secret.clone())).await;
    let remote = |server: &TestServer, path: &str| {
        Client::new()
            .post(server.http_url(path))
            .header("X-Forwarded-For", "127.0.0.1, 203.0.113.1")
    };
    for daemon in [&server, &local] {
        let response = remote(daemon, API).json(&request).send().await.unwrap();
        failure(response, StatusCode::UNAUTHORIZED).await;
    }
    let one = server.register_device_token(&secret, "device-one").await;
    let two = server.register_device_token(&secret, "device-two").await;
    let grant = data(
        remote(&server, API)
            .bearer_auth(&one)
            .json(&request)
            .send()
            .await
            .unwrap(),
    )
    .await;
    let path = format!("{API}/{}", grant["documentId"].as_str().unwrap());
    let body = json!({"ticket":grant["ticket"]});
    let redeem_as = |token: &str| remote(&server, &path).bearer_auth(token).json(&body).send();
    failure(redeem_as(&two).await.unwrap(), StatusCode::NOT_FOUND).await;
    assert_eq!(redeem_as(&one).await.unwrap().status(), StatusCode::OK);
}

mod folder;
mod permissions;

#[cfg(unix)]
mod browse;

#[tokio::test]
async fn workspace_report_keeps_controls_and_bundles_only_permitted_assets() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().join("report");
    fs::create_dir(&base).unwrap();
    fs::write(dir.path().join("outside.js"), "unrelated").unwrap();
    fs::write(base.join("chart.js"), "draw()").unwrap();
    fs::write(base.join("theme.css"), "p{color:green}").unwrap();
    fs::write(base.join("icon.png"), b"\x89PNG\r\n\x1a\n").unwrap();
    let html = r#"<link rel="stylesheet" href="theme.css"><button>Next</button><svg viewBox="0 0 2 2"></svg>
    <img src="icon.png"><script src="chart.js"></script><script src="../outside.js"></script>"#;
    let path = base.join("guide.html");
    fs::write(&path, html).unwrap();
    let grant = data(post(&server, &json!({"purpose":"report","path":path})).await).await;
    let response = redeem(&server, &grant).await;
    assert_eq!(response.headers()["content-type"], "application/json");
    let report = response.json::<Value>().await.unwrap();
    assert_eq!(report["html"], html);
    assert_eq!(report["scripts"]["chart.js"], "draw()");
    assert_eq!(report["scripts"].as_object().unwrap().len(), 1);
    assert!(
        report["styles"]["theme.css"]
            .as_str()
            .unwrap()
            .contains("color:green")
    );
    assert!(
        report["images"]["icon.png"]
            .as_str()
            .unwrap()
            .starts_with("data:image/png")
    );
    assert_eq!(
        redeem(&server, &grant).await.status(),
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn workspace_host_is_an_empty_sandbox_without_document_access() {
    let server = spawn_test_server(None).await;
    let host = server.http_url("/api/html-preview-document/workspace/host");
    let response = Client::new().get(host).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let policy = response.headers()["content-security-policy"]
        .to_str()
        .unwrap();
    let directives: Vec<_> = policy.split(';').map(str::trim).collect();
    for rule in [
        "sandbox allow-scripts",
        "default-src 'none'",
        "connect-src 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "form-action 'none'",
        "base-uri about:",
    ] {
        assert!(directives.contains(&rule), "missing {rule}");
    }
    assert_eq!(response.headers()["referrer-policy"], "no-referrer");
    let body = response.text().await.unwrap();
    assert!(body.contains("workspace-report"));
    assert!(!body.contains("ticket"));
}
