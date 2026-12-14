use mainframe_types::acp::tool_call::ToolCallStatus;
use mainframe_types::acp::update::{ReplayComplete, SessionUpdate, StopReason};
use serde_json::{Value, json};

use super::test_support::{
    CHILD, ROOT, child_tool, chunk, idle, launch, project_all, prompt, root_state, running, tags,
};
use super::*;
use crate::encoder::EncodedItem;
use crate::session_state::updates::create_update;

/// The seeded transcript a resume replays: a launch and its child's items.
fn seeded(launch_status: ToolCallStatus) -> Vec<Vec<EncodedItem>> {
    let launch = EncodedItem::ToolCall {
        id: "tool:a1".into(),
        title: "Find the flaky test".into(),
        kind: mainframe_types::acp::tool_call::ToolKind::Think,
        status: launch_status,
        raw_input: prompt("Find it"),
        content: Vec::new(),
        meta: Some(json!({ "_mainframe.dev": { "subagent": true, "sourceToolCallId": "a1" } })),
    };
    let item = |id: &str| EncodedItem::Message {
        id: id.into(),
        role: crate::encoder::ItemRole::Agent,
        content: Vec::new(),
        meta: Some(json!({ "_mainframe.dev": { "parentToolCallId": "tool:a1" } })),
    };
    vec![vec![launch, item("m1"), item("m2")]]
}

fn replayed(containers: &[Vec<EncodedItem>]) -> Vec<SessionUpdate> {
    containers.iter().flatten().map(create_update).collect()
}

fn marker() -> SessionUpdate {
    SessionUpdate::ReplayComplete(ReplayComplete::default())
}

#[test]
fn a_replay_announces_children_then_marks_each_then_reports_current_state() {
    let containers = seeded(ToolCallStatus::Completed);
    let mut projection = ChildProjection::new(ROOT);
    projection.reset(&containers);
    projection.begin_replay();
    let mut out = project_all(&mut projection, replayed(&containers));
    out.extend(projection.finish_replay());
    out.extend(project_all(
        &mut projection,
        vec![marker(), root_state(idle(StopReason::EndTurn))],
    ));
    assert_eq!(
        tags(&out),
        [
            "chat-1 tool_call_update",
            "chat-1 subagent_update",
            "chat-1/agent/a1 session_message",
            "chat-1 tool_call_content_chunk",
            "chat-1/agent/a1 agent_message",
            "chat-1/agent/a1 agent_message",
            "chat-1/agent/a1 replay_complete",
            "chat-1 replay_complete",
            "chat-1 subagent_update:idle",
            "chat-1/agent/a1 state_update:idle",
            "chat-1 state_update:idle",
        ]
    );
    let announcement = serde_json::to_value(&out[1].update).unwrap();
    assert!(
        announcement.get("state").is_none(),
        "a replayed announcement confirms no state"
    );
}

#[test]
fn an_unfinished_child_stays_unconfirmed_after_a_resume_with_an_idle_root() {
    let containers = seeded(ToolCallStatus::InProgress);
    let mut projection = ChildProjection::new(ROOT);
    projection.reset(&containers);
    projection.begin_replay();
    project_all(&mut projection, replayed(&containers));
    projection.finish_replay();
    let out = project_all(
        &mut projection,
        vec![marker(), root_state(idle(StopReason::Cancelled))],
    );
    assert_eq!(
        tags(&out),
        ["chat-1 replay_complete", "chat-1 state_update:idle"]
    );
    let mut running_root = ChildProjection::new(ROOT);
    running_root.reset(&containers);
    running_root.begin_replay();
    project_all(&mut running_root, replayed(&containers));
    running_root.finish_replay();
    let out = running_root.project(root_state(running()));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1 state_update:running",
        ],
        "the root's running turn still waits on the child"
    );
}

#[test]
fn an_extension_replay_announces_its_children_after_the_payload() {
    let containers = seeded(ToolCallStatus::Completed);
    let mut projection = ChildProjection::new(ROOT);
    projection.reset(&containers);
    projection.begin_replay();
    projection.note_replayed(&replayed(&containers));
    let out = projection.finish_replay();
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update",
            "chat-1/agent/a1 session_message",
            "chat-1 tool_call_content_chunk",
            "chat-1/agent/a1 replay_complete",
        ]
    );
}

#[test]
fn a_seeded_child_item_is_announced_before_its_first_live_frame() {
    let mut projection = ChildProjection::new(ROOT);
    projection.reset(&seeded(ToolCallStatus::InProgress));
    let out = projection.project(chunk("m2"));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 session_message",
            "chat-1/agent/a1 agent_message_chunk",
        ]
    );
}

fn permission(tool_call: &str) -> String {
    json!({
        "jsonrpc": "2.0",
        "id": "gate-r1",
        "method": "session/request_permission",
        "params": {
            "sessionId": ROOT,
            "title": "Allow Bash to run?",
            "subject": { "type": "tool_call", "toolCall": { "toolCallId": tool_call } },
            "options": [],
        },
    })
    .to_string()
}

#[test]
fn a_child_request_goes_out_on_the_child_after_its_announcement() {
    let mut projection = ChildProjection::new(ROOT);
    project_all(
        &mut projection,
        vec![launch("a1", prompt("p"), None), child_tool("t1", "a1")],
    );
    let (before, payload) = projection.scope_request(permission("tool:t1"));
    assert_eq!(
        tags(&before),
        [
            "chat-1 subagent_update:requires_action",
            "chat-1/agent/a1 state_update:requires_action"
        ]
    );
    let request: Value = serde_json::from_str(&payload).unwrap();
    assert_eq!(request["params"]["sessionId"], CHILD);
    assert_eq!(request["id"], "gate-r1", "answers still correlate by id");
    let out = projection.project(root_state(running()));
    assert_eq!(
        tags(&out),
        ["chat-1 state_update:running"],
        "the root's state says nothing of the child's request"
    );
    assert_eq!(
        tags(&projection.on_settled("gate-r1")),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running"
        ],
        "the child works again once its request is settled"
    );
    assert!(projection.on_settled("gate-r1").is_empty());
}

#[test]
fn requests_the_root_owns_pass_through_unchanged() {
    let mut projection = ChildProjection::new(ROOT);
    project_all(
        &mut projection,
        vec![launch("a1", prompt("p"), None), child_tool("t1", "a1")],
    );
    for payload in [
        permission("tool:own"),
        json!({ "jsonrpc": "2.0", "method": "_mainframe.dev/queue_state", "params": {} })
            .to_string(),
    ] {
        let (before, after) = projection.scope_request(payload.clone());
        assert!(before.is_empty());
        assert_eq!(after, payload);
    }
}

#[test]
fn a_form_for_a_child_names_the_child() {
    let mut projection = ChildProjection::new(ROOT);
    project_all(
        &mut projection,
        vec![launch("a1", prompt("p"), None), child_tool("t1", "a1")],
    );
    let form = json!({
        "jsonrpc": "2.0", "id": "gate-q", "method": "elicitation/create",
        "params": { "mode": "form", "sessionId": ROOT, "toolCallId": "tool:t1", "message": "Which?", "requestedSchema": {} },
    });
    let (_, payload) = projection.scope_request(form.to_string());
    assert_eq!(
        serde_json::from_str::<Value>(&payload).unwrap()["params"]["sessionId"],
        CHILD
    );
}

#[test]
fn a_redelivered_request_after_a_resume_without_replay_announces_first() {
    let mut projection = ChildProjection::new(ROOT);
    let mut containers = seeded(ToolCallStatus::InProgress);
    containers[0].push(EncodedItem::ToolCall {
        id: "tool:t1".into(),
        title: "Run the tests".into(),
        kind: mainframe_types::acp::tool_call::ToolKind::Execute,
        status: ToolCallStatus::Pending,
        raw_input: json!({}),
        content: Vec::new(),
        meta: Some(json!({ "_mainframe.dev": { "parentToolCallId": "tool:a1" } })),
    });
    projection.reset(&containers);
    let (before, payload) = projection.scope_request(permission("tool:t1"));
    assert_eq!(
        tags(&before),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 session_message",
            "chat-1 subagent_update:requires_action",
            "chat-1/agent/a1 state_update:requires_action",
        ]
    );
    assert!(payload.contains(CHILD));
}
