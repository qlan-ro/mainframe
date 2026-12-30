//! A chat whose run was cancelled, or could not record it, while it was starting.

use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use serde_json::json;

use crate::store::RunStatus;

use super::agent_test_support::agent_rig;
use super::test_support::{FakePorts, ask_agent_step, definition, manual};

/// The chat exists once the port answers, whatever became of the walk that asked for it.
#[tokio::test]
async fn a_chat_still_starting_when_its_run_is_cancelled_is_stopped() {
    let rig = agent_rig(FakePorts::default()).await;
    rig.port.hold_starts(true);
    let def = definition(vec![ask_agent_step("agent-1", false)]);
    let started = rig
        .engine
        .start_run(&rig.h.automation_id, def, manual(), None);
    let run_id = started.await.unwrap().id;
    rig.engine.spawn_advance(&run_id);
    let (limit, step) = (Duration::from_secs(10), Duration::from_millis(5));
    poll_until(limit, step, async || rig.port.start_count() == 1)
        .await
        .unwrap();

    rig.engine.cancel_run(&run_id).await.unwrap();
    let engine = rig.engine.clone();
    let cancelled = run_id.clone();
    let drained = tokio::spawn(async move { engine.drain(&cancelled).await });
    tokio::task::yield_now().await;
    assert!(!drained.is_finished(), "a chat may still appear");

    rig.port.hold_starts(false);
    drained.await.unwrap();
    tokio::time::timeout(limit, rig.port.wait_for_cancel("chat-1"))
        .await
        .unwrap();
    assert!(rig.port.watch_calls.lock().unwrap().is_empty());
}

/// Without its chat on the checkpoint, nothing would ever wake the step.
#[tokio::test]
async fn a_chat_the_run_could_not_record_is_stopped_and_fails_the_step() {
    let rig = agent_rig(FakePorts::default()).await;
    let reject_park = "CREATE TRIGGER reject_park BEFORE UPDATE ON automation_runs
        WHEN NEW.checkpoint LIKE '%chat-1%'
        BEGIN SELECT RAISE(ABORT, 'disk full'); END";
    let refuse = rig.h.db.call(|conn| Ok(conn.execute_batch(reject_park)?));
    refuse.await.unwrap();

    let run = rig
        .run(vec![ask_agent_step("agent-1", false)], json!({}))
        .await;

    assert_eq!(run.status, RunStatus::Failed);
    let error = run.checkpoint.error.unwrap();
    assert!(error.contains("disk full"), "{error}");
    let stopped = rig.port.wait_for_cancel("chat-1");
    tokio::time::timeout(Duration::from_secs(10), stopped)
        .await
        .unwrap();
}
