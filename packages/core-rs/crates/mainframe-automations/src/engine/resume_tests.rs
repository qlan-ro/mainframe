//! Resume over the same store: replay never re-runs committed steps,
//! and a stranded `running` marker follows the restart-mid-action policy.

use std::sync::{Arc, Mutex};

use serde_json::json;

use crate::domain::{LoopMode, Step};
use crate::store::{RunStatus, StepStatus};

use super::advance::Interpreter;
use super::test_support::{
    FakePorts, ask_agent_step, ask_me_step, completed, cond_is, definition, empty_outputs, harness,
    if_step, loop_step, manual, notify_step, retry_step, run_action_step, set_variable_step, text,
};

const RESTART_ERROR: &str = "engine restarted mid-action; effect unknown";

/// Seeds a checkpoint entry as a previous engine instance would have left it.
async fn seed_step(
    h: &super::test_support::Harness,
    run_id: &str,
    step_ref: &str,
    kind: &str,
    status: StepStatus,
) {
    let (step_ref, kind) = (step_ref.to_string(), kind.into());
    let step_id = step_ref.split('#').next().unwrap().to_string();
    h.store
        .patch_checkpoint(run_id, move |cp| {
            cp.steps.insert(
                step_ref,
                crate::store::CheckpointStep {
                    step_id,
                    kind,
                    status,
                    outputs: matches!(status, StepStatus::Succeeded).then(serde_json::Map::new),
                    error: None,
                    started_at: Some(1),
                    finished_at: matches!(status, StepStatus::Succeeded | StepStatus::Skipped)
                        .then_some(1),
                    chat_id: None,
                    interaction_id: None,
                    wake_at: None,
                    sent: Vec::new(),
                    masked_outputs: None,
                },
            );
        })
        .await
        .unwrap();
}

#[tokio::test]
async fn a_fresh_interpreter_resumes_without_rerunning_succeeded_or_skipped_steps() {
    let h = harness().await;
    let calls = Arc::new(Mutex::new(Vec::<String>::new()));
    let seen = calls.clone();
    let ports = || FakePorts {
        notify: Box::new({
            let seen = seen.clone();
            move |step, _| {
                seen.lock().unwrap().push(step.id.clone());
                completed(empty_outputs())
            }
        }),
        ..FakePorts::default()
    };
    let def = definition(vec![
        notify_step("step-a", vec![text("a")]),
        notify_step("step-skip", vec![text("s")]),
        notify_step("step-b", vec![text("b")]),
    ]);
    let engine1 = h.interpreter(ports());
    let run = engine1
        .start_run(&h.automation_id, def, manual(), None)
        .await
        .unwrap();

    // Crash after step-a committed and step-skip was marked skipped.
    seed_step(&h, &run.id, "step-a", "notify", StepStatus::Succeeded).await;
    seed_step(&h, &run.id, "step-skip", "notify", StepStatus::Skipped).await;

    let engine2 = h.interpreter(ports());
    engine2.advance(&run.id).await.unwrap();

    assert_eq!(*calls.lock().unwrap(), vec!["step-b"]);
    assert_eq!(
        h.store.get_run(&run.id).await.unwrap().unwrap().status,
        RunStatus::Succeeded
    );
}

fn idempotent_engine(
    h: &super::test_support::Harness,
    ports: FakePorts,
    idempotent: bool,
) -> Interpreter {
    let mut deps = h.deps(ports);
    deps.is_idempotent = Some(Arc::new(move |_step| idempotent));
    Interpreter::new(deps)
}

#[tokio::test]
async fn a_stale_running_run_action_reruns_when_the_action_is_idempotent() {
    let h = harness().await;
    let calls = Arc::new(Mutex::new(0u32));
    let seen = calls.clone();
    let ports = FakePorts {
        run_action: Box::new(move |_, _| {
            *seen.lock().unwrap() += 1;
            completed(empty_outputs())
        }),
        ..FakePorts::default()
    };
    let engine = idempotent_engine(&h, ports, true);
    let def = definition(vec![run_action_step("run-1", "idempotent-op", false)]);
    let run = engine
        .start_run(&h.automation_id, def, manual(), None)
        .await
        .unwrap();
    seed_step(&h, &run.id, "run-1", "run_action", StepStatus::Running).await;

    engine.advance(&run.id).await.unwrap();

    assert_eq!(*calls.lock().unwrap(), 1);
    let finished = h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(finished.status, RunStatus::Succeeded);
    assert_eq!(
        finished.checkpoint.steps["run-1"].status,
        StepStatus::Succeeded
    );
}

#[tokio::test]
async fn a_stale_running_run_action_fails_the_run_loudly_by_default() {
    let h = harness().await;
    let engine = h.interpreter(FakePorts::default());
    let def = definition(vec![run_action_step("run-1", "risky-op", false)]);
    let run = engine
        .start_run(&h.automation_id, def, manual(), None)
        .await
        .unwrap();
    seed_step(&h, &run.id, "run-1", "run_action", StepStatus::Running).await;

    engine.advance(&run.id).await.unwrap();

    let finished = h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(finished.status, RunStatus::Failed);
    assert_eq!(finished.checkpoint.error.as_deref(), Some(RESTART_ERROR));
    assert_eq!(
        finished.checkpoint.steps["run-1"].status,
        StepStatus::Failed
    );
}

#[tokio::test]
async fn keep_going_on_the_stale_step_fails_just_that_step_and_continues() {
    let h = harness().await;
    let ports = FakePorts {
        notify: Box::new(|_, _| completed(empty_outputs())),
        ..FakePorts::default()
    };
    let engine = h.interpreter(ports);
    let def = definition(vec![
        run_action_step("run-1", "risky-op", true),
        notify_step("notify-1", vec![text("done")]),
    ]);
    let run = engine
        .start_run(&h.automation_id, def, manual(), None)
        .await
        .unwrap();
    seed_step(&h, &run.id, "run-1", "run_action", StepStatus::Running).await;

    engine.advance(&run.id).await.unwrap();

    let finished = h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(finished.status, RunStatus::Succeeded);
    assert_eq!(
        finished.checkpoint.steps["run-1"].status,
        StepStatus::Failed
    );
    assert_eq!(
        finished.checkpoint.steps["run-1"].error.as_deref(),
        Some(RESTART_ERROR)
    );
    assert_eq!(
        finished.checkpoint.steps["notify-1"].status,
        StepStatus::Succeeded
    );
}

#[tokio::test]
async fn a_stale_running_ask_agent_always_fails_loudly_even_with_an_idempotent_hook() {
    let h = harness().await;
    // Hook says "everything is idempotent" — ask_agent must never consult it.
    let engine = idempotent_engine(&h, FakePorts::default(), true);
    let def = definition(vec![ask_agent_step("agent-1", false)]);
    let run = engine
        .start_run(&h.automation_id, def, manual(), None)
        .await
        .unwrap();
    seed_step(&h, &run.id, "agent-1", "ask_agent", StepStatus::Running).await;

    engine.advance(&run.id).await.unwrap();

    let finished = h.store.get_run(&run.id).await.unwrap().unwrap();
    assert_eq!(finished.status, RunStatus::Failed);
    assert_eq!(finished.checkpoint.error.as_deref(), Some(RESTART_ERROR));
}

/// Resumes `block` with the steps in `ran` already done, and returns every notify.
async fn resumed(block: Step, ran: Vec<(&str, &str)>) -> (RunStatus, Vec<String>) {
    let h = harness().await;
    let calls = Arc::new(Mutex::new(Vec::new()));
    let seen = calls.clone();
    let engine = h.interpreter(FakePorts {
        notify: Box::new(move |_, ctx| {
            seen.lock().unwrap().push(ctx.step_ref.to_string());
            completed(empty_outputs())
        }),
        ..FakePorts::default()
    });
    let run = engine
        .start_run(&h.automation_id, definition(vec![block]), manual(), None)
        .await
        .unwrap();
    for (step_ref, kind) in ran {
        seed_step(&h, &run.id, step_ref, kind, StepStatus::Succeeded).await;
    }
    h.store
        .patch_checkpoint(&run.id, |cp| {
            for entry in cp.steps.values_mut() {
                entry.outputs = json!({"value": "go"}).as_object().cloned();
            }
        })
        .await
        .unwrap();

    engine.advance(&run.id).await.unwrap();

    let finished = h.store.get_run(&run.id).await.unwrap().unwrap();
    let calls = calls.lock().unwrap().clone();
    (finished.status, calls)
}

/// An older engine could answer a condition differently, so what a block already ran outranks it.
#[tokio::test]
async fn a_block_that_already_started_keeps_its_arm_or_pass_whatever_its_condition_says_now() {
    let say = |id: &str| notify_step(id, vec![text("go")]);
    let picked = vec![cond_is("pick", "value", "go")];
    let otherwise = retry_step("deep", 1, vec![ask_me_step("ask"), say("no")]);
    let gate = if_step("gate", picked, vec![say("yes")], vec![otherwise]);
    let pick = set_variable_step("pick", "pick", vec![text("go")]);
    let guarded = vec![
        cond_is("rest", "state", "busy"),
        cond_is("trigger", "enabled", "yes"),
    ];
    let body = vec![ask_me_step("ask"), say("rest")];
    let cases = [
        (
            "an if",
            retry_step("outer", 1, vec![pick, retry_step("inner", 1, vec![gate])]),
            vec![("pick#0", "set_variable"), ("ask#0#0#0", "ask_me")],
            "no#0#0#0",
        ),
        (
            "a loop",
            loop_step("spin", LoopMode::While, guarded, 5, body),
            vec![("ask#0", "ask_me")],
            "rest#0",
        ),
    ];
    for (name, block, ran, expected) in cases {
        let (status, calls) = resumed(block, ran).await;
        assert_eq!(calls, [expected], "{name}");
        assert_eq!(status, RunStatus::Succeeded, "{name}");
    }
}
