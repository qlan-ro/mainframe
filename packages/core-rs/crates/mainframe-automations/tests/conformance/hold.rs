//! A restart to finish an update holds work first. A run that meets the hold goes on once it is called off, or in the
//! next process.

use std::time::Duration;

use serde_json::json;

use crate::harness::{
    CollectingSink, FakeAgentPort, FakeNotifier, Rig, answers, build_actions, build_engine,
    wait_action, wait_status,
};
use mainframe_automations::store::RunStatus;

const HOLD: Duration = Duration::from_secs(30);

#[tokio::test]
async fn a_run_whose_session_was_opening_starts_it_again() {
    for restarted in [true, false] {
        let rig = Rig::completing("the plan").await;
        let engine = rig.engine.clone();
        let (held, was_held) = std::sync::mpsc::channel();
        rig.agent.hold_first_start(move || {
            engine.hold_work(HOLD);
            held.send(()).unwrap();
        });
        let run_id = rig.start("daily-standup").await;
        let waited = move || was_held.recv_timeout(Duration::from_secs(10));
        tokio::task::spawn_blocking(waited).await.unwrap().unwrap();
        if restarted {
            finish_in_the_next_process(&rig, &run_id).await;
        } else {
            rig.engine.release_work();
            wait_status(&rig.engine, &run_id, RunStatus::Succeeded).await;
            assert_eq!(rig.agent.start_count(), 2);
        }
    }
}

#[tokio::test]
async fn a_run_between_two_steps_takes_the_next_one_after_the_restart() {
    let rig = Rig::completing("").await;
    rig.actions.gate("notion.add_row").hold();
    let run_id = rig.start("daily-health-log").await;
    rig.wait(&run_id, RunStatus::Waiting).await;
    let health = json!({ "mood": "great", "appetite": "normal", "sleep": 7, "symptoms": [] });
    let (engine, form) = (rig.engine.clone(), rig.pending().await.id);
    let responding = tokio::spawn(async move { engine.respond(&form, answers(health)).await });
    wait_action(&rig.actions.recorder, "notion.add_row", 1).await;

    rig.engine.hold_work(HOLD);
    rig.actions.gate("notion.add_row").release();
    let run = finish_in_the_next_process(&rig, &run_id).await;
    assert_eq!(rig.recorded("files.append").len(), 0);
    assert_eq!(run.checkpoint.steps.len(), 3);
    responding.abort();
}

/// Boots a second engine over the same store once the first has nothing left to write.
async fn finish_in_the_next_process(
    rig: &Rig,
    run_id: &str,
) -> mainframe_automations::store::RunRecord {
    let settled = async || {
        let run = rig.engine.get_run(run_id).await.unwrap().unwrap();
        let running = mainframe_automations::store::StepStatus::Running;
        run.checkpoint
            .steps
            .values()
            .all(|step| step.status != running)
    };
    let (limit, step) = (Duration::from_secs(10), Duration::from_millis(5));
    mainframe_runtime::test_support::poll_until(limit, step, settled)
        .await
        .expect("the held step still counts as running");
    let next = build_engine(
        &rig.db,
        &rig.creds,
        FakeAgentPort::completing("the plan").into(),
        FakeNotifier::default().into(),
        CollectingSink::default().into(),
        &build_actions(),
    )
    .await;
    next.start().await.unwrap();
    wait_status(&next, run_id, RunStatus::Succeeded).await
}
