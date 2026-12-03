use mainframe_adapter_api::test_support::NullSink;
use serde_json::json;

use super::*;
use crate::event_mapper::handle_notification;
use crate::session_state::SubAgentCard;

fn parent_with_child() -> CodexSessionState {
    let mut state = CodexSessionState {
        thread_id: Some("parent".to_string()),
        current_turn_id: Some("turn-1".to_string()),
        ..Default::default()
    };
    state.sub_agent_cards.insert(
        "child".to_string(),
        SubAgentCard {
            card_id: "card-1".to_string(),
            title: "child".to_string(),
            open: true,
            resolved: false,
            last_message: None,
        },
    );
    state
}

fn compaction(method: &str, thread: &str, id: &str, state: &mut CodexSessionState) {
    let sink: Arc<dyn SessionSink> = Arc::new(NullSink);
    handle_notification(
        method,
        &json!({
            "threadId": thread,
            "turnId": "turn",
            "item": { "type": "contextCompaction", "id": id },
        }),
        &sink,
        state,
    );
}

#[test]
fn a_childs_compaction_leaves_the_parents_compaction_gate_open() {
    let mut state = parent_with_child();

    compaction("item/started", "child", "child-compact", &mut state);
    compaction("item/completed", "child", "child-compact", &mut state);
    assert!(!state.compaction_emitted);

    compaction("item/completed", "parent", "parent-compact", &mut state);
    assert!(state.compaction_emitted);
    assert!(state.compact_item_ids.contains("parent-compact"));
    assert!(!state.compact_item_ids.contains("child-compact"));
}
