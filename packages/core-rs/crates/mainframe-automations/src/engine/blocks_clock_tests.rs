//! Blocks whose condition reads the clock, resumed after the answer has changed.

use std::sync::{Arc, Mutex};

use crate::domain::{Comparator, ConditionRow, ConditionValue, LoopMode, Step};
use crate::store::{RunRecord, RunStatus, StepStatus};

use super::advance::Interpreter;
use super::agent_test_support::wait_for_run;
use super::test_support::{
    FakeClock, FakePorts, break_step, completed, definition, empty_outputs, harness, if_step,
    loop_step, manual, notify_step, token_ref, wait_step,
};

fn now(comparator: Comparator, time: &str) -> Vec<ConditionRow> {
    vec![ConditionRow {
        token: token_ref("builtin", "now", None),
        comparator,
        value: Some(ConditionValue::Text(time.to_string())),
    }]
}

const NOON: &str = "2026-07-12T12:00:00+02:00";

/// Runs `steps` in the morning until `parked_at` waits, lets the afternoon finish
/// it, and returns the refs of the notifications that were sent.
async fn notified_across_noon(steps: Vec<Step>, parked_at: &str) -> Vec<String> {
    let h = harness().await;
    let calls = Arc::new(Mutex::new(Vec::new()));
    let engine = |time: &str| {
        let seen = calls.clone();
        let mut deps = h.deps(FakePorts {
            notify: Box::new(move |_, ctx| {
                seen.lock().unwrap().push(ctx.step_ref.to_string());
                completed(empty_outputs())
            }),
            ..FakePorts::default()
        });
        deps.clock = Arc::new(FakeClock::at(time).unwrap());
        Arc::new(Interpreter::new(deps))
    };
    let waits = |run: &RunRecord| {
        let entry = run.checkpoint.steps.get(parked_at);
        entry.is_some_and(|entry| entry.status == StepStatus::Waiting)
    };

    let morning = engine("2026-07-12T10:00:00+02:00");
    let started = morning.start_run(&h.automation_id, definition(steps), manual(), None);
    let mut run = started.await.unwrap();
    morning.advance(&run.id).await.unwrap();
    run = h.store.get_run(&run.id).await.unwrap().unwrap();
    if !waits(&run) {
        morning.sweep_due(i64::MAX).await.unwrap();
        wait_for_run(&h.store, &run.id, waits).await;
    }

    let afternoon = engine("2026-07-12T13:00:00+02:00");
    afternoon.sweep_due(i64::MAX).await.unwrap();
    let ended = wait_for_run(&h.store, &run.id, |r| r.status.is_terminal()).await;
    assert_eq!(ended.status, RunStatus::Succeeded);
    let sent = calls.lock().unwrap();
    sent.clone()
}

#[tokio::test]
async fn work_that_began_before_a_park_is_finished_the_same_way() {
    let body = || {
        vec![
            notify_step("begin", vec![]),
            wait_step("pause", 100),
            notify_step("end", vec![]),
        ]
    };
    let other = vec![notify_step("other", vec![])];
    let arm = if_step("gate", now(Comparator::Lt, NOON), body(), other);
    let sent = notified_across_noon(vec![arm], "pause").await;
    assert_eq!(sent, ["begin", "end"]);

    let until = now(Comparator::Gt, NOON);
    let pass = loop_step("poll", LoopMode::Until, until, 5, body());
    let sent = notified_across_noon(vec![pass], "pause#0").await;
    assert_eq!(sent, ["begin#0", "end#0"]);
}

#[tokio::test]
async fn a_block_that_did_nothing_before_a_park_stays_done() {
    let late = || vec![notify_step("late", vec![])];
    let after_noon = || if_step("gate", now(Comparator::Gt, NOON), late(), vec![]);
    let no_passes = loop_step(
        "idle",
        LoopMode::While,
        now(Comparator::Gt, NOON),
        1,
        late(),
    );
    let leave = if_step(
        "gate",
        now(Comparator::Lt, NOON),
        vec![break_step("stop")],
        vec![],
    );
    let all_day = now(Comparator::Gt, "2026-07-12T00:00:00+02:00");
    let left = loop_step(
        "once",
        LoopMode::While,
        all_day,
        1,
        vec![leave, late().remove(0)],
    );
    for skipped in [after_noon(), no_passes, left] {
        let sent = notified_across_noon(vec![skipped, wait_step("pause", 100)], "pause").await;
        assert!(sent.is_empty(), "{sent:?}");
    }

    let until = now(Comparator::Gt, NOON);
    let body = vec![wait_step("pause", 100), after_noon()];
    let passes = loop_step("poll", LoopMode::Until, until, 5, body);
    let sent = notified_across_noon(vec![passes], "pause#1").await;
    assert_eq!(sent, ["late#1"]);
}
