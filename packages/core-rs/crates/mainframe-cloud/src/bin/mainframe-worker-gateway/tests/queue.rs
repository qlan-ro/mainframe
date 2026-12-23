use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use reqwest::Client;
use serde_json::json;

use super::{Harness, TICKET, harness, harness_with};

async fn visit(h: &Harness, ticket: &str) {
    let request = Client::new().get(format!("{}/api/projects", h.url));
    request.bearer_auth(ticket).send().await.unwrap();
}

async fn saved(file: &Path) -> String {
    let found = poll_until(
        Duration::from_secs(5),
        Duration::from_millis(10),
        async || file.exists(),
    );
    found.await.unwrap();
    std::fs::read_to_string(file).unwrap()
}

#[tokio::test]
async fn an_admitted_member_gets_the_daemon_its_queue_credential_once() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("queue.credential");
    let h = harness_with(|config| {
        config.queue_credential = Some(file.clone());
        config.enroll_retry = Duration::ZERO;
    })
    .await;
    visit(&h, "unknown").await;
    assert!(h.cloud.lock().unwrap().enrolled.is_empty());

    visit(&h, TICKET).await;
    assert_eq!(saved(&file).await, "credential-1");
    let mode = std::fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
    visit(&h, TICKET).await;
    let enrolled = h.cloud.lock().unwrap().enrolled.clone();
    let expected = json!({"ticket": TICKET, "projectId": "project_1",
        "workerId": "worker_1", "workspaceId": "workspace_1"});
    assert_eq!(enrolled, [expected]);

    std::fs::remove_file(&file).unwrap();
    visit(&h, TICKET).await;
    assert_eq!(saved(&file).await, "credential-2");
}

#[tokio::test]
async fn a_gateway_on_the_private_network_asks_for_no_credential() {
    let h = harness().await;
    visit(&h, TICKET).await;
    assert!(h.cloud.lock().unwrap().enrolled.is_empty());
}
