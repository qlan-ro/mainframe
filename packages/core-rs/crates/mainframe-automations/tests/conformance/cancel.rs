//! Cancel matrix: cancelling during an agent wait, mid-Repeat, and
//! before finalize (mid-`running`) all finalize the run `cancelled`, and a
//! late agent completion for a cancelled run is a NO-OP.
//! Single-engine (no boot sweep), so the only run is the one under test.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use serde_json::json;

use crate::harness::{Rig, answers, wait_action};
use mainframe_automations::EngineError;
use mainframe_automations::ports::AgentOutcome;
use mainframe_automations::store::RunStatus;

fn late_completion() -> Result<AgentOutcome, mainframe_automations::ports::AgentPortError> {
    Ok(AgentOutcome::Completed {
        final_text: "arrived after cancel".to_string(),
    })
}

#[tokio::test]
async fn cancel_during_agent_wait_ignores_a_late_completion() {
    let rig = Rig::manual_agent().await;
    let run_id = rig.start("daily-standup").await;
    rig.wait(&run_id, RunStatus::Waiting).await;

    rig.engine.cancel_run(&run_id).await.unwrap();
    rig.wait(&run_id, RunStatus::Cancelled).await;
    rig.wait_chat_cancel("chat-1").await;

    // The agent finishes late — the wait registration is already gone, so it
    // is dropped: the run stays cancelled and the notify step never runs.
    rig.agent.complete("chat-1", late_completion());
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        rig.engine.wait_for_agent_watcher("chat-1"),
    )
    .await
    .unwrap()
    .unwrap();
    let run = rig.engine.get_run(&run_id).await.unwrap().unwrap();
    assert_eq!(run.status, RunStatus::Cancelled, "no resurrection");
    assert_eq!(
        rig.notifier.sent.lock().unwrap().len(),
        0,
        "notify never ran"
    );
}

#[tokio::test]
async fn cancel_mid_repeat_ignores_a_late_completion() {
    let rig = Rig::manual_agent().await;
    let run_id = rig.start("morning-pr-sweep").await;
    rig.wait(&run_id, RunStatus::Waiting).await; // parked on the first iteration
    assert_eq!(rig.agent.start_count(), 1);

    rig.engine.cancel_run(&run_id).await.unwrap();
    rig.wait(&run_id, RunStatus::Cancelled).await;

    rig.agent.complete("chat-1", late_completion());
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        rig.engine.wait_for_agent_watcher("chat-1"),
    )
    .await
    .unwrap()
    .unwrap();
    let run = rig.engine.get_run(&run_id).await.unwrap().unwrap();
    assert_eq!(run.status, RunStatus::Cancelled);
    assert_eq!(
        rig.agent.start_count(),
        1,
        "the second iteration never started"
    );
}

#[tokio::test]
async fn cancel_before_finalize_aborts_a_running_action() {
    let rig = Rig::completing("").await;
    rig.actions.gate("files.append").hold();
    let run_id = rig.start("daily-health-log").await;
    rig.wait(&run_id, RunStatus::Waiting).await;
    let interaction = rig.pending().await;

    // The walk runs notion, then blocks in files.append with the step committed `running`.
    let payload = answers(
        json!({ "mood": "great", "appetite": "normal", "sleep": 7, "symptoms": ["cough"] }),
    );
    let answered = rig.engine.respond(&interaction.id, payload).await;
    answered.unwrap();
    wait_action(&rig.actions.recorder, "files.append", 1).await;

    rig.engine.cancel_run(&run_id).await.unwrap();
    rig.wait(&run_id, RunStatus::Cancelled).await;

    // Releasing the gate cannot resurrect the run: the aborted walk future was
    // dropped, and the terminal-run guard rejects any straggler commit.
    rig.actions.gate("files.append").release();
    let run = rig.engine.get_run(&run_id).await.unwrap().unwrap();
    assert_eq!(run.status, RunStatus::Cancelled);
}

/// Cleanup deletes the chats it finds, so a chat that appears after it would belong to nothing.
#[tokio::test]
async fn deleting_a_cancelled_automation_waits_for_a_chat_that_is_still_starting() {
    let rig = Rig::manual_agent().await;
    rig.agent.hold_starts(true);
    let run_id = rig.start("daily-standup").await;
    let (limit, step) = (Duration::from_secs(10), Duration::from_millis(5));
    let starting = poll_until(limit, step, async || rig.agent.start_count() == 1);
    starting.await.unwrap();
    rig.engine.cancel_run(&run_id).await.unwrap();

    let run = rig.engine.get_run(&run_id).await.unwrap().unwrap();
    let cleaned = AtomicBool::new(false);
    let delete = rig.engine.delete(&run.automation_id, async |_| {
        cleaned.store(true, Ordering::SeqCst);
        Ok(())
    });
    let release = async {
        for _ in 0..50 {
            rig.engine.get_run(&run_id).await.unwrap();
        }
        assert!(!cleaned.load(Ordering::SeqCst), "a chat may still appear");
        rig.agent.hold_starts(false);
    };
    let (deleted, ()) = tokio::join!(delete, release);
    deleted.unwrap();
    rig.wait_chat_cancel("chat-1").await;
}

#[tokio::test]
async fn a_delete_stops_every_run_and_gives_up_on_a_start_that_hangs() {
    let rig = Rig::manual_agent().await;
    rig.agent.hold_starts(true);
    let first = rig.start("daily-standup").await;
    let first = rig.engine.get_run(&first).await.unwrap().unwrap();
    let automation = &first.automation_id;
    let second = rig.engine.run_manually(automation).await.unwrap();
    let (limit, step) = (Duration::from_secs(10), Duration::from_millis(5));
    let starting = poll_until(limit, step, async || rig.agent.start_count() == 2);
    starting.await.unwrap();

    tokio::time::pause();
    let refused = rig.engine.delete(automation, async |_| Ok(())).await;
    tokio::time::resume();
    assert!(matches!(refused, Err(EngineError::ChatCleanup)));
    for run_id in [&first.id, &second.id] {
        rig.wait(run_id, RunStatus::Cancelled).await;
    }

    rig.agent.hold_starts(false);
    let retried = rig.engine.delete(automation, async |_| Ok(()));
    retried.await.unwrap();
}
