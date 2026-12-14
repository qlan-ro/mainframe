use serde_json::json;

use super::super::tool_call::ToolCallContent;
use super::super::update::{IdleStateUpdate, SessionState, SessionUpdate, StopReason};
use super::*;

fn wire<T: Serialize>(value: &T) -> Value {
    serde_json::to_value(value).unwrap()
}

#[test]
fn background_keeps_unreported_apart_from_none_running() {
    let unreported = SessionState::Idle(IdleStateUpdate {
        stop_reason: Some(StopReason::EndTurn),
        background: None,
        meta: None,
    });
    let none_running = SessionState::Idle(IdleStateUpdate {
        stop_reason: Some(StopReason::EndTurn),
        background: Some(Vec::new()),
        meta: None,
    });
    assert!(wire(&unreported).get("background").is_none());
    assert_eq!(wire(&none_running)["background"], json!([]));
}

#[test]
fn background_items_use_their_schema_tags() {
    let items = vec![
        BackgroundWork::Terminal {
            terminal_id: "t1".into(),
        },
        BackgroundWork::ToolCall {
            tool_call_id: "c1".into(),
        },
        BackgroundWork::Subagent {
            session_id: "root/agent/a1".into(),
        },
    ];
    assert_eq!(
        wire(&items),
        json!([
            { "type": "terminal", "terminalId": "t1" },
            { "type": "tool_call", "toolCallId": "c1" },
            { "type": "subagent", "sessionId": "root/agent/a1" }
        ])
    );
}

#[test]
fn terminal_updates_patch_and_chunks_append() {
    let exited = SessionUpdate::TerminalUpdate(TerminalUpdate {
        terminal_id: "t1".into(),
        exit_status: Some(Some(TerminalExitStatus {
            exit_code: Some(0),
            ..TerminalExitStatus::default()
        })),
        capabilities: Some(None),
        ..TerminalUpdate::default()
    });
    assert_eq!(
        wire(&exited),
        json!({
            "sessionUpdate": "terminal_update",
            "terminalId": "t1",
            "exitStatus": { "exitCode": 0 },
            "capabilities": null
        })
    );
    let chunk = SessionUpdate::TerminalOutputChunk(TerminalOutputChunk {
        terminal_id: "t1".into(),
        data: "aGk=".into(),
    });
    assert_eq!(
        wire(&chunk),
        json!({ "sessionUpdate": "terminal_output_chunk", "terminalId": "t1", "data": "aGk=" })
    );
}

#[test]
fn references_and_cancel_capability_serialize_as_the_schema_names_them() {
    let refs = vec![
        ToolCallContent::Terminal {
            terminal_id: "t1".into(),
        },
        ToolCallContent::Session {
            session_id: "root/agent/a1".into(),
        },
    ];
    assert_eq!(
        wire(&refs),
        json!([
            { "type": "terminal", "terminalId": "t1" },
            { "type": "session", "sessionId": "root/agent/a1" }
        ])
    );
    assert_eq!(
        wire(&CancelCapabilities::cancellable()),
        json!({ "cancel": {} })
    );
}

#[test]
fn cancel_requests_read_their_params() {
    let terminal: CancelTerminalRequest =
        serde_json::from_value(json!({ "sessionId": "s", "terminalId": "t1" })).unwrap();
    assert_eq!(terminal.terminal_id, "t1");
    let call: CancelToolCallRequest =
        serde_json::from_value(json!({ "sessionId": "s", "toolCallId": "c1" })).unwrap();
    assert_eq!(call.tool_call_id, "c1");
}
