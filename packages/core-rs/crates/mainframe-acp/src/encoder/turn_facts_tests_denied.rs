//! A call refused before it ran (#563): ACP still says `failed`, with
//! `toolDenied` saying why, and the turn facts stamp no failure for it.

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, StepOutcome, TurnEnd};
use mainframe_types::acp::tool_call::ToolCallStatus;
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use crate::EncodedItem;
use crate::encoder::encode_containers;
use crate::encoder::turns::stamp_of;

fn message(id: &str, kind: &str, content: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": null,
    }))
    .unwrap()
}

fn bash(id: &str, command: &str, content: &str, denied: bool) -> Value {
    json!({"type": "tool_call", "id": id, "name": "Bash", "input": {"command": command},
        "category": "default",
        "result": {"content": content, "isError": true, "denied": denied}})
}

#[test]
fn a_refused_step_is_failed_to_acp_but_never_a_failure_of_the_turn() {
    let messages = vec![
        message("u1", "user", json!([{"type": "text", "text": "go"}])),
        message(
            "a1",
            "assistant",
            json!([
                bash("t1", "rm -rf build", "User denied permission", true),
                bash("t2", "make", "boom", false),
            ]),
        ),
    ];
    let items: Vec<EncodedItem> = encode_containers(&messages, None)
        .into_iter()
        .flatten()
        .collect();
    let item = |id: &str| items.iter().find(|item| item.id() == id).unwrap();
    let EncodedItem::ToolCall { status, meta, .. } = item("tool:t1") else {
        panic!("expected a tool call");
    };
    assert_eq!(*status, ToolCallStatus::Failed);
    assert_eq!(
        meta.as_ref().unwrap()[MAINFRAME_META_NAMESPACE]["toolDenied"],
        json!(true)
    );
    assert_eq!(stamp_of(item("tool:t1")).unwrap().outcome, None);
    assert_eq!(
        stamp_of(item("tool:t2")).unwrap().outcome,
        Some(StepOutcome::Failed)
    );
}

#[test]
fn an_interrupted_claude_command_stamps_stopped_without_a_failed_step() {
    let mut command = message(
        "a1",
        "assistant",
        json!([bash(
            "t1",
            "sleep 60",
            "[Request interrupted by user for tool use]",
            false
        )]),
    );
    command.metadata = serde_json::from_value(json!({"presentationSources": {
        "version": 1, "sources": [{
            "path": [0], "sourceMessageId": "s", "sourceBlockIndex": 0,
            "presentation": {"version": 1, "provider": "claude", "turnId": "p1",
                "state": "cancelled", "finalEligible": false},
        }],
    }}))
    .unwrap();
    let messages = [
        message("u1", "user", json!([{"type":"text","text":"go"}])),
        command,
    ];
    let items = encode_containers(&messages, None);
    let mut items = items.iter().flatten();
    let facts = stamp_of(items.next().unwrap()).unwrap().facts.unwrap();
    assert_eq!(facts.end, Some(TurnEnd::Stopped));
    let tool = items.next().unwrap();
    assert!(matches!(
        tool,
        EncodedItem::ToolCall {
            status: ToolCallStatus::Cancelled,
            ..
        }
    ));
    assert_eq!(stamp_of(tool).unwrap().outcome, None);
}
