//! A failed entry replays as a failure unless its step keeps going, so the
//! block around it reaches the same verdict on every advance: a retry spends
//! its next attempt on a failure settled out of band, and a keepGoing repeat
//! never resumes the iteration that failed.

use std::sync::{Arc, Mutex};

use serde_json::json;

use crate::domain::Step;
use crate::ports::AgentPortError;
use crate::store::{RunStatus, StepStatus};

use super::StepOutcome;
use super::agent_test_support::{agent_rig, wait_for_run};
use super::test_support::{
    FakePorts, ask_agent_step, ask_me_step, definition, failed, harness, manual,
    manual_with_payload, notify_step, repeat_step, retry_step, run_action_step, text, token_ref,
};

#[tokio::test]
async fn an_agent_failure_settled_out_of_band_spends_the_next_retry_attempt() {
    let rig = agent_rig(FakePorts::default()).await;
    let def = definition(vec![retry_step(
        "guard",
        2,
        vec![ask_agent_step("agent", false)],
    )]);
    let run = rig
        .engine
        .start_run(&rig.h.automation_id, def, manual(), None)
        .await
        .unwrap();
    rig.engine.advance(&run.id).await.unwrap();

    rig.port
        .complete("chat-1", Err(AgentPortError("first attempt".to_string())));
    let second = wait_for_run(&rig.h.store, &run.id, |r| {
        r.checkpoint
            .steps
            .get("agent#1")
            .is_some_and(|e| e.status == StepStatus::Waiting)
    })
    .await;
    assert_eq!(second.status, RunStatus::Waiting);
    assert_eq!(
        second.checkpoint.steps["guard@a0"].status,
        StepStatus::Failed
    );

    rig.port
        .complete("chat-2", Err(AgentPortError("second attempt".to_string())));
    let finished = wait_for_run(&rig.h.store, &run.id, |r| r.status.is_terminal()).await;
    assert_eq!(finished.status, RunStatus::Failed);
    assert_eq!(finished.checkpoint.error.as_deref(), Some("second attempt"));
}

#[tokio::test]
async fn a_replay_never_resumes_the_iteration_a_keep_going_repeat_failed_in() {
    let h = harness().await;
    let actions = Arc::new(Mutex::new(0));
    let counted = actions.clone();
    let engine = h.interpreter(FakePorts {
        run_action: Box::new(move |_, _| {
            *counted.lock().unwrap() += 1;
            failed("action blew up".to_string())
        }),
        ask_me: Box::new(|_, _| StepOutcome::Wait { wake_at: None }),
        ..FakePorts::default()
    });
    let mut repeat = repeat_step(
        "each",
        token_ref("trigger", "items", None),
        vec![
            run_action_step("act", "run_command", false),
            notify_step("after", vec![text("never")]),
        ],
    );
    if let Step::Repeat(block) = &mut repeat {
        block.keep_going = true;
    }
    let def = definition(vec![repeat, ask_me_step("approve")]);
    let run = engine
        .start_run(
            &h.automation_id,
            def,
            manual_with_payload(json!({"items": [1, 2]})),
            None,
        )
        .await
        .unwrap();

    engine.advance(&run.id).await.unwrap();
    // A second advance replays the repeat on its way back to the parked form.
    engine.advance(&run.id).await.unwrap();

    let parked = h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(parked.status, RunStatus::Waiting);
    assert_eq!(*actions.lock().unwrap(), 1);
    assert!(!parked.checkpoint.steps.contains_key("after#0"));
    assert!(!parked.checkpoint.steps.contains_key("act#1"));
}
