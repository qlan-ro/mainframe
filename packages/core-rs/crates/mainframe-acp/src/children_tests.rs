use mainframe_types::acp::content::ContentChunk;
use mainframe_types::acp::tool_call::ToolCallStatus;
use mainframe_types::acp::update::{MessageUpsert, SessionUpdate, StopReason};
use serde_json::json;

use super::test_support::*;
use super::*;

#[test]
fn announces_a_child_on_its_parent_before_anything_names_it() {
    let mut projection = ChildProjection::new(ROOT);
    let mut input = prompt("Find it");
    input["cwd"] = json!("/work/other");
    let out = project_all(
        &mut projection,
        vec![
            launch("a1", input, None),
            child_text("m1", "a1", 0),
            chunk("m1"),
        ],
    );
    assert_eq!(
        tags(&out),
        [
            "chat-1 tool_call_update",
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 session_message",
            "chat-1 tool_call_content_chunk",
            "chat-1/agent/a1 agent_message",
            "chat-1/agent/a1 agent_message_chunk",
        ]
    );
    let announcement = serde_json::to_value(&out[1].update).unwrap();
    assert_eq!(announcement["sessionId"], CHILD);
    assert_eq!(announcement["title"], "Find the flaky test");
    assert_eq!(announcement["description"], "Explore");
    assert_eq!(
        announcement["cwd"], "/work/other",
        "it left the parent's directory"
    );
    let message = serde_json::to_value(&out[3].update).unwrap();
    assert_eq!(message["senderSessionId"], ROOT);
    assert_eq!(message["recipientSessionId"], CHILD);
    assert_eq!(message["content"][0]["text"], "Find it");
    assert_eq!(
        message["_meta"]["_mainframe.dev"]["created"], true,
        "a strict client creates entities only from marked frames"
    );
}

#[test]
fn a_nested_child_is_announced_under_its_immediate_parent() {
    let mut projection = ChildProjection::new(ROOT);
    let out = project_all(
        &mut projection,
        vec![
            launch("a1", prompt("Coordinate"), None),
            launch("b2", prompt("Investigate"), Some("a1")),
            child_text("m2", "b2", 0),
        ],
    );
    assert_eq!(
        tags(&out),
        [
            "chat-1 tool_call_update",
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 session_message",
            "chat-1 tool_call_content_chunk",
            "chat-1/agent/a1 tool_call_update",
            "chat-1/agent/a1 subagent_update:running",
            "chat-1/agent/b2 state_update:running",
            "chat-1/agent/b2 session_message",
            "chat-1/agent/a1 tool_call_content_chunk",
            "chat-1/agent/b2 agent_message",
        ]
    );
    assert_eq!(
        serde_json::to_value(&out[6].update).unwrap()["sessionId"],
        "chat-1/agent/b2"
    );
}

#[test]
fn work_whose_child_cannot_be_identified_stays_on_its_parent() {
    let cases = [
        (
            "a resumed round names no prompt",
            json!({ "to": "a0", "message": "again" }),
        ),
        (
            "an isolated child runs elsewhere",
            json!({ "prompt": "p", "isolation": "worktree" }),
        ),
        (
            "a relative directory is unknown",
            json!({ "prompt": "p", "cwd": "sub/dir" }),
        ),
    ];
    for (name, input) in cases {
        let mut projection = ChildProjection::new(ROOT);
        let out = project_all(
            &mut projection,
            vec![launch("a1", input, None), child_text("m1", "a1", 0)],
        );
        assert_eq!(
            tags(&out),
            ["chat-1 tool_call_update", "chat-1 agent_message"],
            "{name}"
        );
    }
    let mut projection = ChildProjection::new(ROOT);
    let out = projection.project(child_text("m1", "unseen", 0));
    assert_eq!(
        tags(&out),
        ["chat-1 agent_message"],
        "an unknown launch is never guessed"
    );
}

#[test]
fn a_launch_without_child_work_is_never_announced() {
    let mut projection = ChildProjection::new(ROOT);
    let out = project_all(
        &mut projection,
        vec![
            launch("a1", prompt("p"), None),
            status("a1", ToolCallStatus::Completed, Some("done")),
            root_state(idle(StopReason::EndTurn)),
        ],
    );
    assert_eq!(
        tags(&out),
        [
            "chat-1 tool_call_update",
            "chat-1 tool_call_update",
            "chat-1 state_update:idle"
        ]
    );
}

#[test]
fn the_launch_outcome_ends_the_child_on_both_paths() {
    let cases = [
        (ToolCallStatus::Completed, "end_turn"),
        (ToolCallStatus::Failed, "error"),
        (ToolCallStatus::Cancelled, "cancelled"),
    ];
    for (outcome, reason) in cases {
        let mut projection = ChildProjection::new(ROOT);
        project_all(
            &mut projection,
            vec![launch("a1", prompt("p"), None), child_text("m1", "a1", 0)],
        );
        let out = projection.project(status("a1", outcome, Some("result")));
        assert_eq!(
            tags(&out),
            [
                "chat-1 tool_call_update",
                "chat-1 subagent_update:idle",
                "chat-1/agent/a1 state_update:idle",
            ],
            "{reason}"
        );
        let mirror = serde_json::to_value(&out[1].update).unwrap();
        let own = serde_json::to_value(&out[2].update).unwrap();
        assert_eq!(mirror["state"]["stopReason"], reason);
        assert_eq!(own["stopReason"], reason);
    }
}

#[test]
fn a_root_turn_that_ends_without_the_child_end_reports_unknown() {
    let mut projection = ChildProjection::new(ROOT);
    project_all(
        &mut projection,
        vec![launch("a1", prompt("p"), None), child_text("m1", "a1", 0)],
    );
    let out = projection.project(root_state(idle(StopReason::Cancelled)));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:unknown",
            "chat-1/agent/a1 state_update:unknown",
            "chat-1 state_update:idle",
        ]
    );
    let out = projection.project(chunk("m1"));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 agent_message_chunk",
        ],
        "later activity replaces unknown"
    );
}

#[test]
fn a_background_launch_ends_only_when_its_end_is_reported() {
    for input in [
        json!({ "prompt": "p", "run_in_background": true }),
        prompt("p"),
    ] {
        let mut projection = ChildProjection::new(ROOT);
        project_all(
            &mut projection,
            vec![launch("a1", input, None), child_text("m1", "a1", 0)],
        );
        let ack = "Async agent launched successfully. agentId: x";
        let out = project_all(
            &mut projection,
            vec![
                status("a1", ToolCallStatus::Completed, Some(ack)),
                root_state(idle(StopReason::EndTurn)),
            ],
        );
        assert_eq!(
            tags(&out),
            ["chat-1 tool_call_update", "chat-1 state_update:idle"]
        );
        let notice = SessionUpdate::UserMessage(MessageUpsert {
            message_id: "message:9".into(),
            content: Some(Some(vec![text("<task-notification>")])),
            meta: namespace(json!({ "created": true, "turn": {
                "id": "turn:9", "part": 0, "role": "work",
                "completes": [{ "call": "a1", "status": "completed" }],
            } })),
        });
        let out = projection.project(notice);
        assert_eq!(
            tags(&out),
            [
                "chat-1 user_message",
                "chat-1 subagent_update:idle",
                "chat-1/agent/a1 state_update:idle",
            ]
        );
    }
}

#[test]
fn a_user_role_child_item_is_a_message_the_child_received() {
    let mut projection = ChildProjection::new(ROOT);
    projection.project(launch("a1", prompt(""), None));
    let upsert = SessionUpdate::UserMessage(MessageUpsert {
        message_id: "message:3:a1".into(),
        content: Some(Some(vec![text("follow-up")])),
        meta: namespace(json!({ "created": true, "parentToolCallId": "tool:a1" })),
    });
    let piece = SessionUpdate::UserMessageChunk(ContentChunk {
        message_id: "message:3:a1".into(),
        content: text(" more"),
        meta: None,
    });
    let out = project_all(&mut projection, vec![upsert, piece]);
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1 tool_call_content_chunk",
            "chat-1/agent/a1 session_message",
            "chat-1/agent/a1 session_message_chunk",
        ],
        "an empty launch prompt sends no message of its own"
    );
    let message = serde_json::to_value(&out[3].update).unwrap();
    assert_eq!(message["recipientSessionId"], CHILD);
    assert!(
        message.get("senderSessionId").is_none(),
        "no evidence of the sender"
    );
}

#[test]
fn a_later_round_reopens_a_child_whose_work_ended() {
    let mut projection = ChildProjection::new(ROOT);
    project_all(
        &mut projection,
        vec![
            launch("a1", prompt("p"), None),
            child_text("m1", "a1", 0),
            status("a1", ToolCallStatus::Completed, Some("done")),
        ],
    );
    let same_round = projection.project(child_text("m2", "a1", 0));
    assert_eq!(tags(&same_round), ["chat-1/agent/a1 agent_message"]);
    let next_round = projection.project(child_text("m3", "a1", 1));
    assert_eq!(
        tags(&next_round),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 agent_message",
        ]
    );
}
