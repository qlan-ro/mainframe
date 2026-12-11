//! Chat, message and display wire shapes no fixture covers.

use serde_json::{Value, json};

use super::round_trip;
use mainframe_types::chat::{Chat, MessageContent, MessageContentNode, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::content::LeafContent;
use mainframe_types::display::{ChatHistoryPayload, DisplayContent};
use mainframe_types::events::DaemonEvent;

#[test]
fn chat_keeps_null_apart_from_absent() {
    let base = json!({
        "id": "chat_1", "adapterId": "claude", "projectId": "proj_1", "status": "active",
        "createdAt": "t", "updatedAt": "t", "totalCost": 0.0, "totalTokensInput": 0,
        "totalTokensOutput": 0, "lastContextTokensInput": 0, "temporary": false, "noProject": false
    });
    let with = |key: &str, value: Value| {
        let mut chat = base.clone();
        chat[key] = value;
        chat
    };
    for (case, chat) in [
        ("no parent stays absent", base.clone()),
        ("effort null", with("effort", Value::Null)),
        ("parent null", with("parentChatId", Value::Null)),
        ("parent value", with("parentChatId", json!("chat_parent"))),
    ] {
        round_trip::<Chat>(case, chat);
    }
}

#[test]
fn tuning_patch_preserves_absent_null_and_value_on_the_flat_wire() {
    for payload in [
        json!({}),
        json!({"effort":null,"fast":true}),
        json!({"effort":"high","ultracode":false,"adaptiveThinking":null}),
    ] {
        round_trip::<ChatPatch>(&payload.to_string(), payload.clone());
    }
    let patch: ChatPatch = serde_json::from_value(json!({"fast":null})).unwrap();
    assert_eq!(patch.tuning.fast, Some(None));
    assert_eq!(patch.tuning.effort, None);
}

#[test]
fn vendor_session_id_keeps_the_claude_wire_name() {
    let patch = round_trip::<ChatPatch>("patch", json!({"claudeSessionId": "session-1"}));
    assert_eq!(patch.vendor_session_id.as_deref(), Some("session-1"));
    let event = DaemonEvent::ProcessReady {
        process_id: "p".into(),
        vendor_session_id: "session-1".into(),
    };
    assert_eq!(
        serde_json::to_value(event).unwrap(),
        json!({"type":"process.ready","processId":"p","claudeSessionId":"session-1"})
    );
}

#[test]
fn unpersisted_chat_has_unique_ids_shared_timestamps_and_no_internal_wire_fields() {
    let input = NewChat {
        project_id: "project".into(),
        adapter_id: "claude".into(),
        permission_mode: Some("yolo".into()),
        temporary: true,
        ..Default::default()
    };
    let first = Chat::unpersisted(&input);
    let second = Chat::unpersisted(&input);
    assert_ne!(first.id, second.id);
    assert_eq!(first.created_at, first.updated_at);
    assert_eq!(first.project_id, "project");
    let value = serde_json::to_value(first).unwrap();
    assert_eq!(value["temporary"], true);
    assert_eq!(value["planMode"], false);
    assert_eq!(value["permissionMode"], "yolo");
    for field in [
        "vendorSessionEphemeral",
        "scratchPath",
        "tuning",
        "effort",
        "fast",
    ] {
        assert!(value.get(field).is_none(), "{field}");
    }
}

#[test]
fn message_content_shapes_round_trip() {
    let result = |id: &str, images: Option<Value>| {
        let mut v =
            json!({"type": "tool_result", "toolUseId": id, "content": "", "isError": false});
        if let Some(images) = images {
            v["images"] = images;
        }
        v
    };
    let png = json!([{ "mediaType": "image/png", "data": "AAAA" }]);
    round_trip::<MessageContent>("result images", result("t2", Some(png)));
    round_trip::<MessageContent>("result without images", result("t3", None));
    let image =
        json!({"type": "image", "mediaType": "image/png", "data": "AAAA", "parentToolUseId": "t1"});
    round_trip::<LeafContent>("leaf image", image);
}

#[test]
fn tool_call_timing_round_trips_and_invalid_timing_drops_only_itself() {
    let call = |timing: Value| json!({"type":"tool_use", "id":"a", "name":"Bash", "input":{}, "timing": timing});
    round_trip::<MessageContentNode>("valid", call(json!({"startedAt":1000,"completedAt":1200})));
    for timing in [
        json!({"startedAt":-1}),
        json!({"startedAt":1.5}),
        json!({"completedAt":1000}),
        json!({"startedAt":9007199254740992_u64}),
        json!({"startedAt":1000,"completedAt":999}),
        json!({"startedAt":1000,"completedAt":null}),
    ] {
        let parsed: MessageContentNode = serde_json::from_value(call(timing.clone())).unwrap();
        let mut expected = call(Value::Null);
        expected.as_object_mut().unwrap().remove("timing");
        assert_eq!(serde_json::to_value(parsed).unwrap(), expected, "{timing}");
    }
}

#[test]
fn display_content_variants_round_trip() {
    let tool_call = |id: &str, result: Value| json!({"type": "tool_call", "id": id, "name": "Read", "input": {}, "category": "explore", "result": result});
    for (case, value) in [
        (
            "text",
            json!({ "type": "text", "text": "Running tests..." }),
        ),
        ("thinking", json!({ "type": "thinking", "thinking": "hmm" })),
        (
            "tool call result",
            tool_call(
                "t1",
                json!({"content": "x", "isError": false, "truncated": false, "fullBytes": 512}),
            ),
        ),
        (
            "tool call images",
            tool_call(
                "t2",
                json!({"content": "", "isError": false, "images": [{ "mediaType": "image/png", "data": "AAAA" }]}),
            ),
        ),
        (
            "tool call no images",
            tool_call("t3", json!({"content": "ok", "isError": false})),
        ),
        (
            "tool group",
            json!({"type": "tool_group", "calls": [{ "type": "tool_call", "id": "t1", "name": "Grep", "input": {}, "category": "explore" }]}),
        ),
        (
            "task group",
            json!({"type": "task_group", "agentId": "agent_1", "taskArgs": { "description": "Investigate" },
                "calls": [{ "type": "text", "text": "Looking." }], "result": { "content": "done", "isError": false }}),
        ),
        (
            "task progress",
            json!({"type": "task_progress", "items": [{ "id": "t4", "name": "Bash", "input": {}, "category": "progress" }]}),
        ),
        (
            "permission request",
            json!({"type": "permission_request", "request": {"requestId": "r1", "toolName": "Bash",
                "toolUseId": "t1", "input": {}, "suggestions": []}}),
        ),
        (
            "error",
            json!({ "type": "error", "message": "Tool timed out" }),
        ),
        ("compaction", json!({ "type": "compaction" })),
    ] {
        round_trip::<DisplayContent>(case, value);
    }
    round_trip::<ChatHistoryPayload>(
        "history payload",
        json!({
            "messages": [{"id": "dmsg_0001", "chatId": "chat_1", "type": "user",
                "content": [{ "type": "text", "text": "hi" }], "timestamp": "2026-07-08T10:15:30.000Z"}],
            "transcriptMissing": true,
            "workflowRuns": []
        }),
    );
}
