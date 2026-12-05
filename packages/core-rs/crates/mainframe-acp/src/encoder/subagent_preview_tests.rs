#![allow(clippy::unwrap_used, reason = "Test assertions")]

use super::*;
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use serde_json::json;

/// A container holding one sub-agent card with `steps` tool calls.
fn card(steps: usize) -> DisplayMessage {
    let calls: Vec<_> = (0..steps)
        .map(|i| json!({"type":"tool_call","id":format!("step-{i}"),"name":"Read","input":{},"category":"default"}))
        .collect();
    serde_json::from_value(json!({
        "id": "big", "chatId": "chat_1", "type": DisplayMessageType::Assistant,
        "timestamp": "2026-11-30T00:00:00Z",
        "content": [{"type":"task_group","agentId":"task","taskArgs":{},"calls":calls}],
    }))
    .unwrap()
}

#[test]
fn a_card_keeps_its_last_steps_and_says_it_held_more() {
    let mut items = crate::encoder::encode_container(&card(5), None);
    trim_subagent_steps(&mut items);
    let ids: Vec<_> = items.iter().map(EncodedItem::id).collect();
    assert_eq!(
        ids,
        ["tool:task", "tool:step-2", "tool:step-3", "tool:step-4"]
    );
    assert_eq!(meta(&items[0]).unwrap()["subagentEarlierSteps"], true);
}

#[test]
fn a_card_with_few_steps_is_left_whole() {
    let mut items = crate::encoder::encode_container(&card(2), None);
    let whole = items.clone();
    trim_subagent_steps(&mut items);
    assert_eq!(items, whole);
}
