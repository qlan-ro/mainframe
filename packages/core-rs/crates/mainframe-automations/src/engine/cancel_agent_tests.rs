//! Cancelling a run whose agent chat is still starting.

use std::time::Duration;

use mainframe_runtime::test_support::poll_until;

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
