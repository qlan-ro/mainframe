//! Cancelling a run whose agent chat is still starting, or still working.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;

use crate::ports::AgentOutcome;
use crate::store::{RunStatus, StepStatus};

use super::agent_test_support::{agent_rig, wait_for_run};
use super::test_support::{
    FakePorts, ask_agent_step, completed, definition, empty_outputs, manual, notify_step, text,
};

#[tokio::test]
async fn cancelled_run_plus_agent_port_completion_never_resurrects() {
    let notify_calls = Arc::new(Mutex::new(Vec::<String>::new()));
    let notified = notify_calls.clone();
    let rig = agent_rig(FakePorts {
        notify: Box::new(move |step, _| {
            notified.lock().unwrap().push(step.id.clone());
            completed(empty_outputs())
        }),
        ..FakePorts::default()
    })
    .await;
    let def = definition(vec![
        ask_agent_step("agent-1", false),
        notify_step("notify-1", vec![text("should never run")]),
    ]);
    let run = rig
        .engine
        .start_run(&rig.h.automation_id, def, manual(), None)
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();
    assert_eq!(
        rig.h.store.get_run(&run.id).await.unwrap().unwrap().status,
        RunStatus::Waiting
    );

    rig.engine.cancel_run(&run.id).await.unwrap();

    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        rig.port.wait_for_cancel("chat-1"),
    )
    .await
    .unwrap();
    assert_eq!(
        *rig.port.cancels.lock().unwrap(),
        vec!["chat-1".to_string()]
    );

    // The chat completes anyway: the wait is gone, so nothing settles.
    rig.port.complete(
        "chat-1",
        Ok(AgentOutcome::Completed {
            final_text: "too late".to_string(),
        }),
    );
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        rig._verb.wait_for_watcher("chat-1"),
    )
    .await
    .unwrap()
    .unwrap();

    let finished = rig.h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(finished.status, RunStatus::Cancelled);
    assert_eq!(
        finished.checkpoint.steps["agent-1"].status,
        StepStatus::Waiting
    );
    assert!(finished.checkpoint.steps["agent-1"].outputs.is_none());
    assert!(notify_calls.lock().unwrap().is_empty());
}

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

    let engine = rig.engine.clone();
    let cancelled = run_id.clone();
    let drained = tokio::spawn(async move { engine.cancel_and_drain(&cancelled).await });
    wait_for_run(&rig.h.store, &run_id, |r| r.status == RunStatus::Cancelled).await;
    assert!(!drained.is_finished(), "a chat may still appear");

    rig.port.hold_starts(false);
    drained.await.unwrap().unwrap();
    tokio::time::timeout(limit, rig.port.wait_for_cancel("chat-1"))
        .await
        .unwrap();
    assert!(rig.port.watch_calls.lock().unwrap().is_empty());
}
