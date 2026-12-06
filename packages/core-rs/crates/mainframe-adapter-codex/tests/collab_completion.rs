//! A sub-agent's completion: Codex reports it to the parent turn that spawned
//! the child (`subAgentActivity` of kind `completed`). Mainframe writes it on
//! the child's card as `subagentFacts`, live and from history, and the daemon
//! stamps the end on the card (`TurnItemMeta::completes`).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::common;

use std::collections::HashMap;

use common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_adapter_codex::history::convert_thread_items;
use mainframe_adapter_codex::item_types::ThreadItem;
use serde_json::{Value, json};

fn activity(id: &str, kind: &str, child: &str) -> Value {
    json!({"id": id, "type": "subAgentActivity", "kind": kind, "agentThreadId": child,
        "agentPath": format!("/root/{child}")})
}

fn completion_facts() -> Value {
    json!({"status": "completed", "completion": "completed"})
}

#[test]
fn a_live_completion_is_reported_on_the_childs_card() {
    let rec = Recorder::new();
    let sink = rec.sink();
    let mut state = CodexSessionState::default();
    let item = |id: &str, kind: &str, child: &str| json!({"item": activity(id, kind, child), "threadId": "parent"});
    handle_notification(
        "thread/started",
        &json!({"thread": {"id": "parent"}}),
        &sink,
        &mut state,
    );
    handle_notification(
        "item/completed",
        &item("call-1", "started", "child-1"),
        &sink,
        &mut state,
    );
    handle_notification(
        "item/completed",
        &item("subagent-completed-t9", "completed", "child-1"),
        &sink,
        &mut state,
    );
    assert_eq!(
        rec.subagent_facts(),
        vec![("call-1".to_string(), completion_facts())]
    );
    // A completion for a child with no card names nothing.
    handle_notification(
        "item/completed",
        &item("subagent-completed-t10", "completed", "child-2"),
        &sink,
        &mut state,
    );
    assert_eq!(rec.subagent_facts().len(), 1);
}

#[test]
fn a_completion_in_history_is_written_on_the_childs_card() {
    let items: Vec<ThreadItem> = serde_json::from_value(json!([
        activity("call_started5", "started", "child5"),
        activity("subagent-completed-t5", "completed", "child5"),
    ]))
    .unwrap();
    let out = convert_thread_items(&items, "chat1", &HashMap::new(), &HashMap::new());
    let card = out
        .iter()
        .find(|m| {
            serde_json::to_string(&m.content)
                .unwrap()
                .contains("call_started5")
        })
        .unwrap();
    let facts = &card.metadata.as_ref().unwrap()["subagentFacts"]["call_started5"];
    assert_eq!(facts, &completion_facts());
}
