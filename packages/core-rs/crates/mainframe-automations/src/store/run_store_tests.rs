//! Run store: checkpoint persistence, the dedup insert race, resumable listing,
//! and the checkpoint wire shape. Status derivation and terminal-immutability
//! tests live in run_status_tests.rs.

use serde_json::json;

use crate::error::StoreError;

use super::test_support::{harness, seed_automation, step_entry};
use super::{
    AutomationCheckpoint, InteractionStatus, RunStatus, RunTriggerContext, RunTriggerKind,
    StepStatus, TerminalStatus,
};

fn schedule_trigger() -> RunTriggerContext {
    RunTriggerContext {
        kind: RunTriggerKind::Schedule,
        trigger_id: Some("t1".to_string()),
        scheduled_for: Some("2026-07-12T09:00:00".to_string()),
        ..RunTriggerContext::manual()
    }
}

#[tokio::test]
async fn duplicate_dedup_key_loses_the_insert_race() {
    let h = harness().await;
    let a = seed_automation(&h, "dedup").await;
    let key = Some("t1|2026-07-12T09:00:00".to_string());

    h.runs
        .create_run(&a.id, a.definition.clone(), schedule_trigger(), key.clone())
        .await
        .unwrap();
    for retired in [false, true] {
        if retired {
            h.db.call(|db|{
                db.execute_batch("INSERT INTO retired_triggers SELECT automation_id,trigger_dedup_key FROM automation_runs;
                    DELETE FROM automation_runs")?;
                Ok(())
            }).await.unwrap();
        }
        let err = h
            .runs
            .create_run(&a.id, a.definition.clone(), schedule_trigger(), key.clone())
            .await
            .unwrap_err();
        assert!(
            matches!(err, StoreError::DuplicateFire { .. }),
            "retired={retired}, got {err:?}"
        );
    }
}

#[tokio::test]
async fn list_live_runs_returns_running_and_waiting_only() {
    let h = harness().await;
    let a = seed_automation(&h, "live").await;
    let mk = |key: &str| {
        let definition = a.definition.clone();
        let id = a.id.clone();
        let key = Some(format!("t|{key}"));
        let runs = &h.runs;
        async move {
            runs.create_run(&id, definition, schedule_trigger(), key)
                .await
                .unwrap()
        }
    };
    let running = mk("1").await;
    let waiting = mk("2").await;
    let done = mk("3").await;

    let mut parked = waiting.checkpoint.clone();
    parked.wake_at = Some(4_102_444_800_000);
    h.runs.save_checkpoint(&waiting.id, parked).await.unwrap();
    h.runs
        .finalize(&done.id, TerminalStatus::Succeeded, None)
        .await
        .unwrap();

    let mut live: Vec<String> = h
        .runs
        .list_live_runs()
        .await
        .unwrap()
        .into_iter()
        .map(|r| r.id)
        .collect();
    live.sort();
    let mut expected = vec![running.id, waiting.id];
    expected.sort();
    assert_eq!(live, expected);
}

#[tokio::test]
async fn corrupt_checkpoint_row_is_finalized_failed_and_excluded_from_live() {
    let h = harness().await;
    let a = seed_automation(&h, "corrupt").await;
    let id = a.id.clone();
    h.db
        .call(move |conn| {
            conn.execute(
                "INSERT INTO automation_runs (id, automation_id, status, trigger_dedup_key, checkpoint, started_at)
                 VALUES ('bad-run', ?1, 'running', NULL, 'not json', 1)",
                [&id],
            )?;
            Ok(())
        })
        .await
        .unwrap();

    let form = h.interactions.create("bad-run", "s1", "Pick", vec![]);
    let form = form.await.unwrap();

    assert!(h.runs.list_live_runs().await.unwrap().is_empty());
    let closed = h.interactions.get(&form.id).await.unwrap().unwrap();
    assert_eq!(closed.status, InteractionStatus::Cancelled);

    let failed = h.runs.get_run("bad-run").await.unwrap().unwrap();
    assert_eq!(failed.status, RunStatus::Failed);
    assert_eq!(
        failed.checkpoint.error.as_deref(),
        Some("corrupt checkpoint")
    );
    assert!(failed.finished_at.is_some());
}

#[tokio::test]
async fn checkpoint_serde_matches_the_node_wire_shape() {
    // Explicit nulls for the nullable fields; optional fields omitted.
    let entry = step_entry("s1", StepStatus::Succeeded);
    let value = serde_json::to_value(&entry).unwrap();
    assert_eq!(
        value,
        json!({
            "stepId": "s1",
            "kind": "notify",
            "status": "succeeded",
            "outputs": null,
            "error": null,
            "startedAt": 1,
            "finishedAt": null
        })
    );

    let checkpoint = AutomationCheckpoint::new(
        crate::domain::AutomationDefinition {
            triggers: vec![],
            steps: vec![],
        },
        RunTriggerContext::manual(),
    );
    let value = serde_json::to_value(&checkpoint).unwrap();
    assert_eq!(
        value,
        json!({
            "definition": {"triggers": [], "steps": []},
            "trigger": {"kind": "manual"},
            "steps": {},
            "wakeAt": null,
            "error": null
        })
    );
}

#[tokio::test]
async fn a_save_of_another_connection_does_not_fail_the_run() {
    let h = harness().await;
    let a = seed_automation(&h, "busy").await;
    let run = h
        .runs
        .create_run(&a.id, a.definition.clone(), schedule_trigger(), None)
        .await
        .unwrap();
    let other = rusqlite::Connection::open(h._dir.path().join("automations.db")).unwrap();
    other.busy_timeout(std::time::Duration::ZERO).unwrap();

    let saved = h.runs.patch_checkpoint(&run.id, move |checkpoint| {
        let _ = other.execute("UPDATE automations SET name = 'renamed'", []); /* may be busy */
        checkpoint.wake_at = Some(7);
    });

    assert_eq!(saved.await.unwrap().checkpoint.wake_at, Some(7));
}
