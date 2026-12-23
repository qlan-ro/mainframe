//! Blocks whose condition reads the clock, resumed after the answer has changed.

use std::sync::{Arc, Mutex};

use crate::domain::{Comparator, ConditionRow, ConditionValue, LoopMode, Step};
use crate::store::RunStatus;

use super::advance::Interpreter;
use super::agent_test_support::wait_for_run;
use super::test_support::{
    FakeClock, FakePorts, completed, definition, empty_outputs, harness, if_step, loop_step,
    manual, notify_step, token_ref, wait_step,
};

fn now(comparator: Comparator, time: &str) -> Vec<ConditionRow> {
    vec![ConditionRow {
        token: token_ref("builtin", "now", None),
        comparator,
        value: Some(ConditionValue::Text(time.to_string())),
    }]
}

#[tokio::test]
async fn work_that_began_before_a_park_is_finished_the_same_way() {
    let noon = "2026-07-12T12:00:00+02:00";
    let body = || {
        let wait = wait_step("pause", 100);
        vec![
            notify_step("begin", vec![]),
            wait,
            notify_step("end", vec![]),
        ]
    };
    let other = vec![notify_step("other", vec![])];
    let blocks: [(Step, &[&str]); 2] = [
        (
            if_step("gate", now(Comparator::Lt, noon), body(), other),
            &["begin", "end"],
        ),
        (
            loop_step(
                "poll",
                LoopMode::Until,
                now(Comparator::Gt, noon),
                5,
                body(),
            ),
            &["begin#0", "end#0"],
        ),
    ];
    for (block, expected) in blocks {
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

        let morning = engine("2026-07-12T10:00:00+02:00");
        let started = morning.start_run(&h.automation_id, definition(vec![block]), manual(), None);
        let run = started.await.unwrap();
        morning.advance(&run.id).await.unwrap();

        let afternoon = engine("2026-07-12T13:00:00+02:00");
        afternoon.sweep_due(i64::MAX).await.unwrap();
        let ended = wait_for_run(&h.store, &run.id, |r| r.status.is_terminal()).await;
        assert_eq!(ended.status, RunStatus::Succeeded);
        assert_eq!(*calls.lock().unwrap(), expected);
    }
}
