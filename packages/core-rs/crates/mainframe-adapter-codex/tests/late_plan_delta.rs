use crate::common;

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

#[test]
fn only_a_completed_turn_asks_to_approve_its_plan() {
    for (status, asks) in [("completed", 1), ("interrupted", 0), ("failed", 0)] {
        let recorder = Recorder::new();
        let mut state = CodexSessionState {
            thread_id: Some("parent".into()),
            current_turn_id: Some("turn".into()),
            ..Default::default()
        };
        for (method, params) in [
            (
                "item/completed",
                json!({"threadId": "parent", "turnId": "turn", "item": {
                    "type": "plan", "id": "p", "text": "1. Fix it"}}),
            ),
            (
                "turn/completed",
                json!({"threadId": "parent", "turn": {"id": "turn", "status": status}}),
            ),
        ] {
            handle_notification(method, &params, &recorder.sink(), &mut state);
        }
        let cards = recorder.permissions();
        assert_eq!(cards.len(), asks, "{status}");
        for card in cards {
            assert_eq!(card.tool_name, "ExitPlanMode");
            assert_eq!(card.input["plan"], "1. Fix it");
        }
    }
}
