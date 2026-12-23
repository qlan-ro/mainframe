//! The due-sweep failing an overdue `ask_agent` step: the failure is committed
//! and streamed in the sweep, and the advance that finalizes runs in its own
//! task.

use serde_json::json;

use crate::domain::Step;
use crate::store::{RunRecord, RunStatus};

use super::agent_test_support::{agent_rig, wait_for_run};
use super::test_support::{FakePorts, ask_agent_step, definition, manual, wait_step};

#[tokio::test]
async fn deadline_sweep_fails_an_overdue_agent_step() {
    let rig = agent_rig(FakePorts::default()).await;
    let step = match ask_agent_step("agent-1", false) {
        Step::AskAgent(mut s) => {
            s.timeout_minutes = Some(1);
            Step::AskAgent(s)
        }
        _ => unreachable!(),
    };
    let def = definition(vec![step]);
    let run = rig
        .engine
        .start_run(&rig.h.automation_id, def, manual(), None)
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();

    let parked = rig.h.store.get_run(&run.id).await.unwrap().unwrap();
    let wake_at = parked.checkpoint.wake_at.unwrap();

    // Not due yet: nothing changes.
    rig.engine.sweep_due(wake_at - 1).await.unwrap();
    assert_eq!(
        rig.h.store.get_run(&run.id).await.unwrap().unwrap().status,
        RunStatus::Waiting
    );

    rig.engine.sweep_due(wake_at + 1).await.unwrap();
    // The sweep commits the failure and hands the advance to a task.
    let finished = wait_for_run(&rig.h.store, &run.id, |r| r.status.is_terminal()).await;
    assert_eq!(finished.status, RunStatus::Failed);
    assert_eq!(
        finished.checkpoint.steps["agent-1"].error.as_deref(),
        Some("agent step deadline exceeded")
    );
}

#[tokio::test]
async fn deadline_failure_streams_the_step_transition_before_finalizing() {
    // The agent settle path emits RunUpdated as soon as it writes a step
    // failure; the deadline sweep must stream the same transition, not just
    // the terminal record that follows it.
    let rig = agent_rig(FakePorts::default()).await;
    let step = match ask_agent_step("agent-1", false) {
        Step::AskAgent(mut s) => {
            s.timeout_minutes = Some(1);
            Step::AskAgent(s)
        }
        _ => unreachable!(),
    };
    let run = rig
        .engine
        .start_run(&rig.h.automation_id, definition(vec![step]), manual(), None)
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();
    let wake_at = rig
        .h
        .store
        .get_run(&run.id)
        .await
        .unwrap()
        .unwrap()
        .checkpoint
        .wake_at
        .unwrap();
    let before = rig.h.sink.run_updates().len();

    rig.engine.sweep_due(wake_at + 1).await.unwrap();
    // The terminal emit comes from the advance the sweep spawned.
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(10),
        std::time::Duration::from_millis(5),
        async || {
            rig.h.sink.run_updates()[before..]
                .iter()
                .any(|u| u.status.is_terminal())
        },
    )
    .await
    .expect("terminal update before timeout");

    let swept: Vec<(String, RunStatus, Option<String>)> = rig.h.sink.run_updates()[before..]
        .iter()
        .map(|update| (update.id.clone(), update.status, update.error.clone()))
        .collect();
    assert_eq!(
        swept,
        vec![
            (run.id.clone(), RunStatus::Running, None),
            (
                run.id.clone(),
                RunStatus::Failed,
                Some("agent step deadline exceeded".to_string())
            ),
        ]
    );
}

#[tokio::test]
async fn a_run_that_cannot_be_written_does_not_hold_up_the_other_due_runs() {
    let rig = agent_rig(FakePorts::default()).await;
    let steps = || vec![wait_step("pause", 100)];
    let stuck = rig.run(steps(), json!({})).await;
    let healthy = rig.run(steps(), json!({})).await;
    let trigger = format!(
        "CREATE TRIGGER stuck BEFORE UPDATE ON automation_runs WHEN old.id = '{}'
         BEGIN SELECT RAISE(ABORT, 'disk full'); END;",
        stuck.id
    );
    rig.h
        .db
        .call(move |conn| Ok(conn.execute_batch(&trigger)?))
        .await
        .unwrap();

    let due = healthy.checkpoint.wake_at.unwrap();
    rig.engine.sweep_due(due).await.unwrap();
    let done = |r: &RunRecord| r.status == RunStatus::Succeeded;
    wait_for_run(&rig.h.store, &healthy.id, done).await;
    assert_eq!(rig.reload(&stuck).await.status, RunStatus::Waiting);
}
