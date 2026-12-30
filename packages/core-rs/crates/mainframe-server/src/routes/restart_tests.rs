use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::routes::automations_test_support::{AutomationsHarness, automations_ctx, notify_body};

const HOLD: &str = "POST /api/restart-work";

impl AutomationsHarness {
    async fn working(&self) -> Value {
        let (status, work) = self.client.send("GET /api/restart-work", "").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(work["pid"], std::process::id());
        work["count"].clone()
    }

    async fn start(&self, automation: &str) {
        let run = format!("POST /api/automations/{automation}/runs");
        let (status, _) = self.client.send(&run, "").await;
        assert_eq!(status, StatusCode::ACCEPTED);
    }

    async fn wait_for_run(&self, automation: &str, status: &str) {
        let reached = async || self.runs(automation).await[0]["status"] == status;
        poll_until(Duration::from_secs(5), Duration::from_millis(10), reached)
            .await
            .unwrap_or_else(|_| panic!("the run never became {status}"));
    }
}

#[tokio::test]
async fn a_run_that_starts_during_the_hold_waits_and_goes_on_once_the_restart_is_called_off() {
    let app = automations_ctx().await;
    let automation = app.create(notify_body("Note", json!([]))).await;
    let (status, work) = app.client.send(HOLD, json!({"expected": 0})).await;
    assert_eq!((status, &work["count"]), (StatusCode::OK, &json!(0)));

    app.start(&automation).await;
    let moved = async || app.runs(&automation).await[0]["status"] != "running";
    let waited = poll_until(Duration::from_millis(200), Duration::from_millis(10), moved).await;
    assert!(waited.is_err(), "the run went on during the hold");

    let (status, _) = app.client.send("DELETE /api/restart-work", "").await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    app.wait_for_run(&automation, "succeeded").await;
}

#[tokio::test]
async fn a_changed_count_refuses_the_restart_and_holds_nothing() {
    let app = automations_ctx().await;
    let automation = app.create(notify_body("Note", json!([]))).await;
    let (status, work) = app.client.send(HOLD, json!({"expected": 1})).await;
    assert_eq!((status, &work["count"]), (StatusCode::CONFLICT, &json!(0)));
    app.start(&automation).await;
    app.wait_for_run(&automation, "succeeded").await;
}

#[tokio::test]
async fn a_run_waiting_for_a_person_or_a_time_does_not_hold_up_the_restart() {
    let app = automations_ctx().await;
    let answer = json!([{"key": "mood", "type": "text", "required": false}]);
    for step in [
        json!({"id": "pause", "kind": "wait", "seconds": 300}),
        json!({"id": "form", "kind": "ask_me", "title": "Check-in", "fields": answer}),
    ] {
        let mut body = notify_body("Waits", json!([]));
        body["definition"]["steps"] = json!([step]);
        let automation = app.create(body).await;
        app.start(&automation).await;
        app.wait_for_run(&automation, "waiting").await;
        // The run is marked as waiting just before its worker lets go of it.
        let idle = async || app.working().await == 0;
        poll_until(Duration::from_secs(5), Duration::from_millis(10), idle)
            .await
            .unwrap_or_else(|_| panic!("still holds up the restart: {step}"));
    }
}

#[tokio::test]
async fn only_this_computer_can_hold_work() {
    let app = automations_ctx().await;
    for (header, value) in [
        ("x-forwarded-for", "203.0.113.7"),
        ("origin", "https://example.com"),
    ] {
        let request = app.client.request(HOLD).header(header, value);
        let request = request.header("content-type", "application/json");
        let sent = request.body(r#"{"expected":0}"#).send().await.unwrap();
        assert!(sent.status().is_client_error(), "{header}");
    }
    assert_eq!(app.working().await, 0);
}
