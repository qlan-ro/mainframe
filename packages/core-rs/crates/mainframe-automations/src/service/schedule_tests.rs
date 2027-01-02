//! What a schedule promises: the next run of a saved one, and which dates can be saved.

use serde_json::json;

use crate::domain::{AutomationCreateInput, AutomationScope, Trigger};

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

fn session_finished() -> Trigger {
    serde_json::from_value(json!({"id": "event", "kind": "event", "event": "session.finished"}))
        .unwrap()
}

#[tokio::test]
async fn listing_unscheduled_automations_does_not_require_project_data() {
    let (engine, _sink, dir) = engine().await;
    let mut input = notify_input("On finish");
    input.definition.triggers.push(session_finished());
    let created = engine.create(input).await.unwrap();

    let db = rusqlite::Connection::open(dir.path().join("automations.db")).unwrap();
    db.execute("ALTER TABLE projects RENAME TO unavailable", [])
        .unwrap();

    assert_eq!(engine.list().await.unwrap(), [created]);
}

#[tokio::test]
async fn an_automation_of_a_removed_project_has_no_next_run() {
    let (engine, _sink, _dir) = engine().await;
    let mut input = scheduled("Hourly", json!({ "type": "every_n_hours", "n": 1 }));
    let everywhere = engine.create(input.clone()).await.unwrap();
    assert!(everywhere.next_run_at.is_some());

    input.definition.triggers.insert(0, session_finished());
    let mixed = engine.create(input.clone()).await.unwrap();
    assert_eq!(mixed.next_run_at, everywhere.next_run_at);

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
    let stored = stored.unwrap();
    let id = stored.id;
    let renamed = engine
        .update(&id, stored.updated_at, once("Release day", past))
        .await
        .unwrap();
    assert_eq!(renamed.name, "Release day");

    let moved = once("Release day", "2026-07-02T09:00");
    assert!(engine.update(&id, renamed.updated_at, moved).await.is_err());
    let moved = once("Release day", "2026-08-01T09:00");
    assert!(engine.update(&id, renamed.updated_at, moved).await.is_ok());
}
