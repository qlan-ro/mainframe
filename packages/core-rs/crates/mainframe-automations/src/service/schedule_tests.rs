//! What a schedule promises: the next run of a saved one, and which dates can be saved.

use serde_json::json;

use crate::domain::{AutomationCreateInput, AutomationScope};

use super::service_tests::{engine, notify_input};

fn scheduled(name: &str, schedule: serde_json::Value) -> AutomationCreateInput {
    let mut input = notify_input(name);
    let trigger =
        json!({ "id": "t1", "kind": "schedule", "onMissed": "skip", "schedule": schedule });
    input.definition.triggers = vec![serde_json::from_value(trigger).unwrap()];
    input
}

fn once(name: &str, at: &str) -> AutomationCreateInput {
    scheduled(name, json!({ "type": "once", "at": at }))
}

#[tokio::test]
async fn an_automation_of_a_removed_project_has_no_next_run() {
    let (engine, _sink, _dir) = engine().await;
    let mut input = scheduled("Hourly", json!({ "type": "every_n_hours", "n": 1 }));
    let everywhere = engine.create(input.clone()).await.unwrap();
    assert!(everywhere.next_run_at.is_some());

    input.scope = AutomationScope::Project;
    input.project_id = Some("removed".into());
    let paused = engine.create(input).await.unwrap();
    assert_eq!(paused.next_run_at, None);
}

#[tokio::test]
async fn a_one_off_that_has_run_stays_while_the_rest_is_edited() {
    // The clock stands at 12 July 2026.
    let (engine, _sink, _dir) = engine().await;
    let past = "2026-07-01T09:00";
    assert!(engine.create(once("Release", past)).await.is_err());

    let stored = engine.automations.create(once("Release", past)).await;
    let id = stored.unwrap().id;
    let renamed = engine.update(&id, once("Release day", past)).await.unwrap();
    assert_eq!(renamed.name, "Release day");

    let moved = once("Release day", "2026-07-02T09:00");
    assert!(engine.update(&id, moved).await.is_err());
    let moved = once("Release day", "2026-08-01T09:00");
    assert!(engine.update(&id, moved).await.is_ok());
}
