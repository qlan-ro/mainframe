//! Branches that run side by side, from a `parallel` block or a `repeat` with `concurrency` above
//! 1, with real out-of-band settles. Both go through `run_branches`.

use serde_json::json;

use crate::domain::Step;
use crate::ports::{AgentOutcome, AgentPortError};
use crate::store::{RunRecord, RunStatus, StepStatus};

use super::agent_test_support::{agent_rig, wait_for_run};
use super::test_support::{
    FakePorts, ask_agent_step, completed, concurrent_repeat_step, cond_is, empty_outputs, failed,
    if_step, notify_step, parallel_step, repeat_step, token_ref, wait_step,
};

fn items(output: &str) -> crate::domain::TokenRef {
    token_ref("trigger", output, None)
}

fn done() -> AgentOutcome {
    AgentOutcome::Completed {
        final_text: "done".to_string(),
    }
}

fn status(run: &RunRecord, step_ref: &str) -> Option<StepStatus> {
    run.checkpoint.steps.get(step_ref).map(|entry| entry.status)
}

/// The entries a user sees, without the engine's own markers.
fn timeline(run: &RunRecord) -> Vec<&str> {
    let steps = run.checkpoint.steps.iter();
    let mut refs: Vec<&str> = steps
        .filter(|(_, entry)| !entry.kind.is_engine_marker())
        .map(|(step_ref, _)| step_ref.as_str())
        .collect();
    refs.sort();
    refs
}

/// The blocks sit inside a sequential repeat, so a marker has to carry the whole iteration chain.
#[tokio::test]
async fn branches_start_together_and_the_lowest_failed_one_decides_once_all_settle() {
    use StepStatus::{Failed, Succeeded};
    let agent = |id: &str| vec![ask_agent_step(id, false)];
    let blocks = [
        (
            concurrent_repeat_step("block", items("items"), 2, agent("agent")),
            ["agent#0#0", "agent#0#1"],
        ),
        (
            parallel_step("block", vec![agent("agent"), agent("other")]),
            ["agent#0#0", "other#0#1"],
        ),
    ];
    for (block, leaves) in blocks {
        let boom = AgentPortError("branch one blew up".to_string());
        for (first, then, error, outcomes) in [
            (
                (1, Err(boom)),
                Ok(AgentOutcome::Errored),
                Some("the agent’s session failed"),
                [Failed, Failed],
            ),
            (
                (0, Ok(AgentOutcome::Interrupted)),
                Ok(done()),
                Some("the agent’s session was interrupted"),
                [Failed, Succeeded],
            ),
            ((0, Ok(done())), Ok(done()), None, [Succeeded, Succeeded]),
        ] {
            let name = format!("{} {error:?}", leaves[1]);
            let rig = agent_rig(FakePorts::default()).await;
            let steps = vec![repeat_step("outer", items("outer"), vec![block.clone()])];
            let payload = json!({"outer": ["x"], "items": ["a", "b"]});
            let parked = rig.run(steps, payload).await;
            assert_eq!(parked.status, RunStatus::Waiting, "{name}");
            for leaf in leaves {
                assert_eq!(
                    status(&parked, leaf),
                    Some(StepStatus::Waiting),
                    "{name}: {leaf}"
                );
            }

            let (branch, outcome) = first;
            let sibling = 1 - branch;
            let markers = ["block@c#0#0", "block@c#0#1"];
            rig.port.complete(&format!("chat-{}", branch + 1), outcome);
            wait_for_run(&rig.h.store, &parked.id, |r| {
                status(r, markers[branch]).is_some()
            })
            .await;
            rig.engine.advance(&parked.id).await.unwrap();
            let halfway = rig.reload(&parked).await;
            assert_eq!(
                rig.port.start_count(),
                2,
                "{name}: a walk never restarts a branch"
            );
            assert_eq!(halfway.status, RunStatus::Waiting, "{name}");
            assert_eq!(
                status(&halfway, markers[branch]),
                Some(outcomes[branch]),
                "{name}"
            );
            assert_eq!(
                status(&halfway, leaves[sibling]),
                Some(StepStatus::Waiting),
                "{name}"
            );

            rig.port.complete(&format!("chat-{}", sibling + 1), then);
            let finished = wait_for_run(&rig.h.store, &parked.id, |r| r.status.is_terminal()).await;
            assert_eq!(finished.checkpoint.error.as_deref(), error, "{name}");
            let expected = error.map_or(RunStatus::Succeeded, |_| RunStatus::Failed);
            assert_eq!(finished.status, expected, "{name}");
            assert_eq!(
                markers.map(|m| status(&finished, m)),
                outcomes.map(Some),
                "{name}"
            );
            assert_eq!(timeline(&finished), leaves, "{name}");
        }
    }
}

#[tokio::test]
async fn each_branch_runs_its_own_body_to_the_end() {
    let rig = agent_rig(FakePorts {
        notify: Box::new(|step, _| match step.id.as_str() {
            "broken" => failed("broken on arrival".to_string()),
            _ => completed(empty_outputs()),
        }),
        ..FakePorts::default()
    })
    .await;
    let ping = |id: &str| notify_step(id, vec![]);
    let split = parallel_step(
        "split",
        vec![
            vec![ping("broken")],
            vec![ask_agent_step("kept", true), ping("after")],
            vec![ping("before"), ask_agent_step("slow", false)],
        ],
    );
    let parked = rig.run(vec![split], json!({})).await;
    assert_eq!(
        timeline(&parked),
        ["before#2", "broken#0", "kept#1", "slow#2"]
    );
    assert_eq!(parked.status, RunStatus::Waiting);

    rig.port.complete("chat-1", Ok(AgentOutcome::Errored));
    let halfway = wait_for_run(&rig.h.store, &parked.id, |r| {
        status(r, "split@c#1").is_some()
    })
    .await;
    assert_eq!(status(&halfway, "kept#1"), Some(StepStatus::Failed));
    assert_eq!(status(&halfway, "after#1"), Some(StepStatus::Succeeded));
    assert_eq!(status(&halfway, "split@c#1"), Some(StepStatus::Succeeded));
    assert_eq!(status(&halfway, "slow#2"), Some(StepStatus::Waiting));

    rig.port.complete("chat-2", Ok(done()));
    let finished = wait_for_run(&rig.h.store, &parked.id, |r| r.status.is_terminal()).await;
    assert_eq!(
        finished.checkpoint.error.as_deref(),
        Some("broken on arrival")
    );
}

#[tokio::test]
async fn each_branch_wakes_at_its_own_deadline() {
    let rig = agent_rig(FakePorts::default()).await;
    let Step::AskAgent(mut agent) = ask_agent_step("agent", false) else {
        unreachable!("ask_agent_step builds an AskAgent")
    };
    agent.timeout_minutes = Some(5);
    let is_short = vec![cond_is("current", "item", "short")];
    let body = if_step(
        "route",
        is_short,
        vec![wait_step("pause", 100)],
        vec![Step::AskAgent(agent)],
    );
    let block = concurrent_repeat_step("block", items("items"), 3, vec![body]);
    let parked = rig
        .run(vec![block], json!({"items": ["short", "a", "b"]}))
        .await;
    let wake_at = |step_ref: &str| parked.checkpoint.steps[step_ref].wake_at.unwrap();
    let (pause, a, b) = (wake_at("pause#0"), wake_at("agent#1"), wake_at("agent#2"));
    assert!(pause < a.min(b));
    assert_eq!(parked.checkpoint.wake_at, Some(pause));

    rig.engine.sweep_due(pause).await.unwrap();
    let halfway = wait_for_run(&rig.h.store, &parked.id, |r| {
        status(r, "block@c#0").is_some()
    })
    .await;
    assert_eq!(status(&halfway, "block@c#0"), Some(StepStatus::Succeeded));
    assert_eq!(timeline(&halfway), ["agent#1", "agent#2", "pause#0"]);
    assert_eq!(status(&halfway, "agent#1"), Some(StepStatus::Waiting));
    assert_eq!(halfway.status, RunStatus::Waiting);
    assert_eq!(halfway.checkpoint.wake_at, Some(a.min(b)));

    rig.engine.sweep_due(a.max(b)).await.unwrap();
    let finished = wait_for_run(&rig.h.store, &parked.id, |r| r.status.is_terminal()).await;
    let error = Some("agent step deadline exceeded");
    assert_eq!(finished.checkpoint.error.as_deref(), error);
    for marker in ["block@c#1", "block@c#2"] {
        let entry = &finished.checkpoint.steps[marker];
        assert_eq!(entry.status, StepStatus::Failed, "{marker}");
        assert_eq!(entry.error.as_deref(), error, "{marker}");
    }
}

/// Refs that only look like this block's branches must not free up its budget: `ping#2` from an
/// earlier repeat, and `agent#0#2` from a repeat inside branch 0.
#[tokio::test]
async fn refs_that_end_like_a_branch_do_not_start_it_over_budget() {
    let rig = agent_rig(FakePorts {
        notify: Box::new(|_, _| completed(empty_outputs())),
        ..FakePorts::default()
    })
    .await;
    let inner = repeat_step(
        "inner",
        items("items"),
        vec![ask_agent_step("agent", false)],
    );
    let steps = vec![
        repeat_step("warmup", items("items"), vec![notify_step("ping", vec![])]),
        concurrent_repeat_step("block", items("items"), 2, vec![inner]),
    ];
    let parked = rig.run(steps, json!({"items": ["a", "b", "c"]})).await;
    let warmup = ["ping#0", "ping#1", "ping#2"];
    assert_eq!(
        timeline(&parked),
        [&["agent#0#0", "agent#1#0"], &warmup[..]].concat()
    );

    for (chat, next) in [("chat-1", "agent#0#1"), ("chat-3", "agent#0#2")] {
        rig.port.complete(chat, Ok(done()));
        wait_for_run(&rig.h.store, &parked.id, |r| status(r, next).is_some()).await;
    }
    rig.engine.advance(&parked.id).await.unwrap();
    let walked = rig.reload(&parked).await;
    let started = ["agent#0#0", "agent#0#1", "agent#0#2", "agent#1#0"];
    assert_eq!(timeline(&walked), [&started, &warmup[..]].concat());
    assert_eq!(walked.status, RunStatus::Waiting);
}

/// Absent or 1 must leave exactly the checkpoint a plain repeat always wrote, with no markers.
#[tokio::test]
async fn only_concurrency_above_one_brings_in_the_branch_driver() {
    let body = || vec![notify_step("greet", vec![])];
    let markers: &[&str] = &["block@c#0", "block@c#1", "block@c#2", "block@w"];
    for (name, block, markers) in [
        (
            "absent",
            repeat_step("block", items("items"), body()),
            &[][..],
        ),
        (
            "1",
            concurrent_repeat_step("block", items("items"), 1, body()),
            &[],
        ),
        (
            "2",
            concurrent_repeat_step("block", items("items"), 2, body()),
            markers,
        ),
    ] {
        let rig = agent_rig(FakePorts {
            notify: Box::new(|_, _| completed(empty_outputs())),
            ..FakePorts::default()
        })
        .await;
        let finished = rig
            .run(vec![block], json!({"items": ["a", "b", "c"]}))
            .await;
        assert_eq!(finished.status, RunStatus::Succeeded, "{name}");
        let mut refs: Vec<&str> = finished
            .checkpoint
            .steps
            .keys()
            .map(String::as_str)
            .collect();
        refs.sort();
        assert_eq!(
            refs,
            [markers, &["greet#0", "greet#1", "greet#2"]].concat(),
            "{name}"
        );
    }
}
