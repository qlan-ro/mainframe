//! How the CLI reads `/api` envelopes and `/health` from the daemon.

use serde_json::json;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

async fn client_for(server: &MockServer) -> DaemonClient {
    DaemonClient::with_base_url(server.uri()).unwrap()
}

async fn mount(server: &MockServer, route: &str, response: ResponseTemplate) {
    Mock::given(method("GET"))
        .and(path(route))
        .respond_with(response)
        .mount(server)
        .await;
}

async fn get_list(client: &DaemonClient) -> Result<Vec<String>, CliError> {
    client.api("Listing", client.get("/api/list")).await
}

#[tokio::test]
async fn api_returns_the_envelope_data() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/api/list",
        ResponseTemplate::new(200).set_body_json(json!({ "success": true, "data": ["a", "b"] })),
    )
    .await;
    let client = client_for(&server).await;
    assert_eq!(get_list(&client).await.unwrap(), ["a", "b"]);
}

#[tokio::test]
async fn api_reports_the_daemon_error_message() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/api/list",
        ResponseTemplate::new(400)
            .set_body_json(json!({ "success": false, "error": "Auth not configured" })),
    )
    .await;
    let client = client_for(&server).await;
    assert_eq!(
        get_list(&client).await.unwrap_err().to_string(),
        "Listing failed: Auth not configured"
    );
}

#[tokio::test]
async fn api_reports_the_status_when_an_error_body_is_not_an_envelope() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/api/list",
        ResponseTemplate::new(500).set_body_string("boom"),
    )
    .await;
    let client = client_for(&server).await;
    assert_eq!(
        get_list(&client).await.unwrap_err().to_string(),
        "Listing failed: 500 Internal Server Error"
    );
}

#[tokio::test]
async fn api_rejects_a_success_without_data() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/api/list",
        ResponseTemplate::new(200).set_body_json(json!({ "success": true })),
    )
    .await;
    let client = client_for(&server).await;
    assert_eq!(
        get_list(&client).await.unwrap_err().to_string(),
        "Listing failed: malformed response: no data"
    );
}

#[tokio::test]
async fn api_honours_an_envelope_that_reports_failure() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/api/list",
        ResponseTemplate::new(200)
            .set_body_json(json!({ "success": false, "error": "Invalid code", "data": [] })),
    )
    .await;
    let client = client_for(&server).await;
    assert_eq!(
        get_list(&client).await.unwrap_err().to_string(),
        "Listing failed: Invalid code"
    );
}

#[tokio::test]
async fn health_reads_the_bare_body() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/health",
        ResponseTemplate::new(200).set_body_json(json!({
            "status": "ok",
            "version": "2.11.1",
            "pid": 42,
            "timestamp": "2026-12-01T00:00:00.000Z",
            "tunnelUrl": null,
        })),
    )
    .await;
    let health = client_for(&server).await.health().await.unwrap();
    assert_eq!(health.status, "ok");
    assert_eq!(health.version, "2.11.1");
    assert_eq!(health.tunnel_url, None);
}

#[tokio::test]
async fn health_rejects_a_body_that_is_not_the_daemon_health_shape() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/health",
        ResponseTemplate::new(200).set_body_string("<html>not mainframe</html>"),
    )
    .await;
    let err = client_for(&server).await.health().await.unwrap_err();
    assert!(
        err.to_string().starts_with("Health check failed:"),
        "unexpected error: {err}"
    );
}

#[tokio::test]
async fn a_closed_port_is_unreachable() {
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let client = DaemonClient::new(port).unwrap();
    assert_eq!(
        client.health().await.unwrap_err().to_string(),
        format!("Cannot reach daemon at http://127.0.0.1:{port}. Is it running?")
    );
}
