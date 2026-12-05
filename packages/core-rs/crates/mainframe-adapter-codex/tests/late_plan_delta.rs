#[expect(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Shared test fixtures"
)]
mod common;

use common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use serde_json::json;

#[test]
fn late_parent_delta_cannot_restore_a_completed_plan() {
    let sink = Recorder::new().sink();
    let mut state = CodexSessionState {
        thread_id: Some("parent".into()),
        current_turn_id: Some("turn".into()),
        ..Default::default()
    };
    let delta = json!({"threadId": "parent", "turnId": "turn", "itemId": "p", "delta": "step"});
    handle_notification("item/plan/delta", &delta, &sink, &mut state);
    assert!(state.current_turn_plan.is_some());
    handle_notification(
        "turn/completed",
        &json!({"threadId": "parent", "turn": {"id": "turn", "status": "completed", "items": []}}),
        &sink,
        &mut state,
    );
    assert!(state.current_turn_id.is_none());
    handle_notification("item/plan/delta", &delta, &sink, &mut state);
    assert!(state.current_turn_plan.is_none());
}
