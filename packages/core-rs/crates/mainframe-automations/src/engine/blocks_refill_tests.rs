//! How a `repeat` with `concurrency` refills a slot within one walk.

use serde_json::json;

use crate::store::RunStatus;

use super::agent_test_support::agent_rig;
use super::test_support::{
    FakePorts, ask_agent_step, completed, concurrent_repeat_step, cond_is, empty_outputs, failed,
    if_step, notify_step, token_ref,
};

/// A slot freed while its neighbours park goes to the next item at once, unless something failed.
#[tokio::test]
async fn an_item_that_finishes_at_once_makes_room_for_the_next() {
    for (quick, started) in [
        ("ok", vec!["agent#1", "agent#2", "quick#0"]),
        ("broken", vec!["agent#1", "quick#0"]),
    ] {
        let rig = agent_rig(FakePorts {
            notify: Box::new(move |_, _| match quick {
                "ok" => completed(empty_outputs()),
                error => failed(error.to_string()),
            }),
            ..FakePorts::default()
        })
        .await;
        let is_quick = vec![cond_is("current", "item", "quick")];
        let quick_arm = vec![notify_step("quick", vec![])];
        let slow_arm = vec![ask_agent_step("agent", false)];
        let body = vec![if_step("route", is_quick, quick_arm, slow_arm)];
        let block = concurrent_repeat_step("block", token_ref("trigger", "items", None), 2, body);
        let payload = json!({"items": ["quick", "a", "b"]});
        let parked = rig.run(vec![block], payload).await;
        let steps = parked.checkpoint.steps.iter();
        let mut timeline: Vec<&str> = steps
            .filter(|(_, entry)| !entry.kind.is_engine_marker())
            .map(|(step_ref, _)| step_ref.as_str())
            .collect();
        timeline.sort();
        assert_eq!(timeline, started, "{quick}");
        assert_eq!(parked.status, RunStatus::Waiting, "{quick}");
    }
}
