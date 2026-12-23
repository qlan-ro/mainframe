//! The blocks that read a condition: which arm an `if` takes, and how many passes a `loop` runs.

use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use crate::domain::{ConditionMatch, LoopMode, Step};
use crate::store::{RunRecord, RunStatus};
use crate::tokens::render;

use super::agent_test_support::agent_rig;
use super::test_support::{
    FakePorts, break_step, completed, concurrent_repeat_step, cond_is, if_step, loop_step,
    notify_step, parallel_step, repeat_step, retry_step, set_variable_step, text, token, token_ref,
};

/// Runs `steps` and returns every notify as `stepRef message`. The Nth one outputs `states[N]`,
/// or "pending" past the end.
async fn run(
    steps: Vec<Step>,
    payload: Value,
    states: &'static [&str],
) -> (RunRecord, Vec<String>) {
    let calls = Arc::new(Mutex::new(Vec::new()));
    let seen = calls.clone();
    let rig = agent_rig(FakePorts {
        notify: Box::new(move |step, ctx| {
            let mut seen = seen.lock().unwrap();
            let state = states.get(seen.len()).unwrap_or(&"pending");
            let message = render(&step.message, ctx.scope, ctx.names);
            seen.push(format!("{} {message}", ctx.step_ref));
            completed([("state".to_string(), json!(state))].into_iter().collect())
        }),
        ..FakePorts::default()
    })
    .await;
    let finished = rig.run(steps, payload).await;
    let calls = calls.lock().unwrap().clone();
    (finished, calls)
}

#[tokio::test]
async fn an_if_runs_one_arm_and_only_that_arm_has_outputs_afterwards() {
    let steps = vec![
        if_step(
            "outer",
            vec![cond_is("trigger", "scope", "xs")],
            vec![notify_step("xs", vec![text("go")])],
            vec![if_step(
                "inner",
                vec![cond_is("trigger", "scope", "s")],
                vec![notify_step("s", vec![text("go")])],
                vec![notify_step("other", vec![text("go")])],
            )],
        ),
        notify_step(
            "after",
            vec![
                text("xs="),
                token("xs", "state", None),
                text(" s="),
                token("s", "state", None),
                text(" other="),
                token("other", "state", None),
            ],
        ),
    ];
    for (scope, taken, after) in [
        ("xs", "xs", "after xs=done s= other="),
        ("s", "s", "after xs= s=done other="),
        ("big", "other", "after xs= s= other=done"),
    ] {
        let (finished, calls) = run(steps.clone(), json!({"scope": scope}), &["done"]).await;
        assert_eq!(calls, [format!("{taken} go"), after.to_string()], "{scope}");
        assert_eq!(finished.status, RunStatus::Succeeded, "{scope}");
        // Neither the block nor the arm it skipped leaves an entry.
        let mut entries: Vec<&String> = finished.checkpoint.steps.keys().collect();
        entries.sort();
        assert_eq!(entries, ["after", taken], "{scope}");
    }
}

/// Name, steps, probe states, expected calls, expected error.
type LoopCase = (
    &'static str,
    Vec<Step>,
    &'static [&'static str],
    &'static [&'static str],
    Option<&'static str>,
);

#[tokio::test]
async fn a_loop_reads_its_condition_again_before_every_pass() {
    let probe = || notify_step("probe", vec![text("check")]);
    let until_green = |passes: u32, body: Vec<Step>| {
        let green = vec![cond_is("probe", "state", "green")];
        loop_step("poll", LoopMode::Until, green, passes, body)
    };
    let busy = vec![cond_is("probe", "state", "busy")];
    let guarded = [busy.clone(), vec![cond_is("trigger", "enabled", "yes")]].concat();
    let seeded = vec![cond_is("seed", "value", "green")];
    let either = [seeded.clone(), vec![cond_is("probe", "state", "green")]].concat();
    let mut until_either = loop_step("poll", LoopMode::Until, either, 10, vec![probe()]);
    if let Step::Loop(block) = &mut until_either {
        block.match_mode = ConditionMatch::Any;
    }
    let pending = vec![cond_is("probe", "state", "pending")];
    let leave = if_step("gate", pending, vec![break_step("stop")], vec![]);
    let show_item = notify_step("probe", vec![token("current", "item", None)]);
    let people = token_ref("trigger", "people", None);

    let cases: Vec<LoopCase> = vec![
        (
            "until stops after the pass that meets it",
            vec![until_green(10, vec![probe()])],
            &["pending", "pending", "green"],
            &["probe#0 check", "probe#1 check", "probe#2 check"],
            None,
        ),
        (
            "until already met before the loop",
            vec![
                set_variable_step("seed", "state", vec![text("green")]),
                loop_step("poll", LoopMode::Until, seeded, 10, vec![probe()]),
            ],
            &[],
            &[],
            None,
        ),
        (
            "until either is met, and one was before the loop",
            vec![
                set_variable_step("seed", "state", vec![text("green")]),
                until_either,
            ],
            &[],
            &[],
            None,
        ),
        (
            // Nothing has reported a state yet, so the first pass always runs.
            "while keeps going as long as it matches",
            vec![loop_step("spin", LoopMode::While, busy, 10, vec![probe()])],
            &["busy", "busy", "idle"],
            &["probe#0 check", "probe#1 check", "probe#2 check"],
            None,
        ),
        (
            "met on the last pass it may run",
            vec![until_green(2, vec![probe()])],
            &["pending", "green"],
            &["probe#0 check", "probe#1 check"],
            None,
        ),
        (
            "while, with a row about the body and one that is already false",
            vec![loop_step(
                "spin",
                LoopMode::While,
                guarded,
                10,
                vec![probe()],
            )],
            &["busy"],
            &[],
            None,
        ),
        (
            "running out of passes",
            vec![until_green(2, vec![probe()])],
            &[],
            &["probe#0 check", "probe#1 check"],
            Some("loop 'poll' stopped after 2 passes without its condition being met"),
        ),
        (
            "a break in an if leaves the loop, not the run",
            vec![
                until_green(10, vec![probe(), leave]),
                notify_step("after", vec![text("done")]),
            ],
            &[],
            &["probe#0 check", "after done"],
            None,
        ),
        (
            "a loop pass keeps the enclosing repeat's item",
            vec![repeat_step(
                "each",
                people,
                vec![until_green(5, vec![show_item])],
            )],
            &["green", "green"],
            &["probe#0#0 ana", "probe#1#0 bo"],
            None,
        ),
    ];
    for (name, steps, states, expected, error) in cases {
        let (finished, calls) = run(steps, json!({"people": ["ana", "bo"]}), states).await;
        assert_eq!(calls, expected, "{name}");
        assert_eq!(finished.checkpoint.error.as_deref(), error, "{name}");
        let status = error.map_or(RunStatus::Succeeded, |_| RunStatus::Failed);
        assert_eq!(finished.status, status, "{name}");
    }
}

#[tokio::test]
async fn a_nested_block_reads_what_the_pass_around_it_already_produced() {
    let people = || token_ref("trigger", "people", None);
    let read = || {
        let message = vec![text("saw "), token("probe", "state", None)];
        vec![notify_step("read", message)]
    };
    let open = vec![cond_is("read", "state", "open")];
    for (name, nested) in [
        ("retry", retry_step("in", 2, read())),
        ("loop", loop_step("in", LoopMode::Until, open, 3, read())),
        ("parallel", parallel_step("in", vec![read()])),
        ("repeat", repeat_step("in", people(), read())),
        (
            "side by side",
            concurrent_repeat_step("in", people(), 2, read()),
        ),
    ] {
        let body = vec![notify_step("probe", vec![text("check")]), nested];
        let steps = vec![repeat_step("each", people(), body)];
        let payload = json!({"people": ["ana"]});
        let (_, calls) = run(steps, payload, &["seen", "open"]).await;
        assert_eq!(calls, ["probe#0 check", "read#0#0 saw seen"], "{name}");
    }
}
