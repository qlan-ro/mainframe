//! What a paired phone is told when an automation fails, over a real engine and an Expo stand-in.

use std::sync::Arc;

use mainframe_automations::credentials::FileCredentialStore;
use serde_json::json;
use tokio::sync::broadcast;

use super::DaemonNotifier;
use crate::routes::automations_test_support::{automations_telling, notify_body};
use crate::routes::expo_test_support::Expo;

#[tokio::test]
async fn the_phone_gets_one_silent_notice_with_the_step_and_the_reason() {
    let mut expo = Expo::start().await;
    let dir = tempfile::tempdir().unwrap();
    let (tx, _rx) = broadcast::channel(16);
    let notifier = Arc::new(DaemonNotifier::new(tx, expo.services(dir.path()).push));
    let store = FileCredentialStore::load(dir.path().join("credentials.json")).await;
    let h = automations_telling(notifier, Arc::new(store), dir).await;

    let mut body = notify_body("Nightly update", json!([]));
    let request = |id: &str, url: &str| json!({ "id": id, "kind": "run_action", "actionId": "http.request", "params": { "url": [url] } });
    let twice = json!({ "id": "again", "kind": "retry", "maxAttempts": 2, "steps": [request("h1", "http://127.0.0.1:1/log")] });
    body["definition"]["steps"] = json!([
        { "id": "v1", "kind": "set_variable", "name": "note", "value": ["x"] },
        twice,
        { "id": "n1", "kind": "notify", "message": ["never sent"] }
    ]);
    let id = h.create(body).await;
    let run = h.engine.run_manually(&id).await.unwrap();

    let push = expo.next().await;
    assert_eq!(push["title"], "Nightly update failed");
    assert_eq!(
        push["body"],
        "Step 2, HTTP request: 127.0.0.1 didn’t answer"
    );
    let data = json!({ "type": "automation_failed", "runId": run.id, "automationId": id });
    assert_eq!(push["data"], data);
    assert_eq!(push.get("sound"), None);
}
