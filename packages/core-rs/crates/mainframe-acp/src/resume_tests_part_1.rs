use std::collections::HashMap;

use mainframe_types::acp::jsonrpc::RequestId;
use mainframe_types::acp::update::{SessionState as WireSessionState, SessionUpdate};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::display::{
    DisplayContent, DisplayMessage, DisplayMessageType, StreamingLeafKind,
};
use serde_json::json;

use super::*;

fn dmsg(id: &str, content: Vec<DisplayContent>) -> DisplayMessage {
    DisplayMessage {
        id: id.to_string(),
        chat_id: "chat_1".to_string(),
        r#type: DisplayMessageType::Assistant,
        content,
        timestamp: "2026-08-28T00:00:00.000Z".to_string(),
        metadata: None,
    }
}

fn text(s: &str) -> DisplayContent {
    DisplayContent::Leaf(mainframe_types::content::LeafContent::Text {
        text: s.to_string(),
        parent_tool_use_id: None,
    })
}

fn thinking(s: &str) -> DisplayContent {
    DisplayContent::Leaf(mainframe_types::content::LeafContent::Thinking {
        thinking: s.to_string(),
        parent_tool_use_id: None,
    })
}

fn control_request(request_id: &str) -> ControlRequest {
    ControlRequest {
        request_id: request_id.to_string(),
        tool_name: "Bash".to_string(),
        tool_use_id: "toolu_01A".to_string(),
        input: HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

#[derive(Default)]
struct FakePort {
    messages: Vec<DisplayMessage>,
    pending: Vec<ControlRequest>,
    running: bool,
    started_at_ms: Option<i64>,
    streaming: Option<StreamingLeafKind>,
}

impl ResumePort for FakePort {
    fn resume_snapshot<'a>(&'a self, _session_id: &'a str) -> BoxFuture<'a, ResumeSnapshot> {
        Box::pin(async move {
            ResumeSnapshot {
                messages: self.messages.clone(),
                streaming: self.streaming,
                pending: self.pending.clone(),
            }
        })
    }

    fn is_running(&self, _session_id: &str) -> bool {
        self.running
    }

    fn turn_started_at_ms(&self, _session_id: &str) -> Option<i64> {
        self.started_at_ms
    }
}

fn resume_request(replay_from: Option<Value>) -> JsonRpcRequest {
    let mut params = json!({
        "sessionId": "chat_1",
        "cwd": "/tmp",
    });
    if let Some(cursor) = replay_from {
        params["replayFrom"] = cursor;
    }
    JsonRpcRequest {
        jsonrpc: "2.0".to_string(),
        id: Some(RequestId::Number(1)),
        method: "session/resume".to_string(),
        params: Some(params),
    }
}

#[tokio::test]
async fn a_start_cursor_replays_every_item_as_a_create() {
    let port = FakePort {
        messages: vec![dmsg("dmsg_1", vec![text("hello")])],
        ..FakePort::default()
    };
    let (response, replay) = dispatch_resume(
        resume_request(Some(json!({ "type": "start" }))),
        &port,
        None,
    )
    .await;

    assert!(matches!(
        response.outcome,
        mainframe_types::acp::jsonrpc::JsonRpcOutcome::Result { .. }
    ));
    assert_eq!(
        replay.updates.len(),
        2,
        "content update plus the trailing turn state"
    );
    assert!(matches!(
        replay.updates[0],
        SessionUpdate::AgentMessage(ref upsert) if upsert.message_id == "message:0:top:dmsg_1"
    ));
    assert!(matches!(
        replay.updates[1],
        SessionUpdate::StateUpdate(WireSessionState::Idle(ref idle)) if idle.stop_reason.is_none()
    ));
}

/// `ResumeReplay.containers` is the per-container shape `encode_containers`
/// produced; flattened, it must equal `items` exactly — the flat form stays the
/// one `plan`/`itemCount` use.
#[tokio::test]
async fn containers_flatten_to_items() {
    let port = FakePort {
        messages: vec![
            dmsg("dmsg_1", vec![text("hello")]),
            dmsg("dmsg_2", vec![thinking("hmm"), text("world")]),
        ],
        ..FakePort::default()
    };
    let (_response, replay) = dispatch_resume(
        resume_request(Some(json!({ "type": "start" }))),
        &port,
        None,
    )
    .await;

    assert_eq!(replay.containers.len(), 2, "one entry per DisplayMessage");
    let flattened: Vec<_> = replay.containers.iter().flatten().cloned().collect();
    assert_eq!(flattened, replay.items);
}

/// `dispatch_resume` diffs the snapshot against a fresh `SessionState`, so
/// every replayed item goes through `create_update` — every item frame in the
/// replay must carry the creation marker.
#[tokio::test]
async fn a_replay_create_carries_the_marker() {
    let port = FakePort {
        messages: vec![
            dmsg("dmsg_1", vec![text("hello")]),
            dmsg("dmsg_2", vec![text("world")]),
        ],
        ..FakePort::default()
    };
    let (_response, replay) = dispatch_resume(
        resume_request(Some(json!({ "type": "start" }))),
        &port,
        None,
    )
    .await;

    let item_frames: Vec<_> = replay
        .updates
        .iter()
        .filter(|u| !matches!(u, SessionUpdate::StateUpdate(_)))
        .collect();
    assert_eq!(item_frames.len(), 2, "one create per replayed item");
    for frame in item_frames {
        let SessionUpdate::AgentMessage(upsert) = frame else {
            panic!("expected an AgentMessage create, got {frame:?}");
        };
        let meta = upsert
            .meta
            .clone()
            .flatten()
            .expect("every replay create carries meta");
        assert_eq!(
            meta[mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE]["created"],
            json!(true),
            "message {} must carry the creation marker",
            upsert.message_id
        );
    }
}

#[tokio::test]
async fn a_known_cursor_replays_only_items_after_it() {
    let port = FakePort {
        messages: vec![
            dmsg("dmsg_1", vec![text("first")]),
            dmsg("dmsg_2", vec![text("second")]),
        ],
        ..FakePort::default()
    };
    let (_response, replay) = dispatch_resume(
        resume_request(Some(
            json!({ "type": "_mainframe.dev/item", "itemId": "message:0:top:dmsg_1" }),
        )),
        &port,
        None,
    )
    .await;

    assert_eq!(replay.updates.len(), 2);
    assert!(matches!(
        replay.updates[0],
        SessionUpdate::AgentMessage(ref upsert) if upsert.message_id == "message:0:top:dmsg_2"
    ));
}

#[tokio::test]
async fn an_unknown_cursor_gets_a_full_replay_with_the_compaction_marker() {
    let port = FakePort {
        messages: vec![dmsg("dmsg_1", vec![text("hello")])],
        ..FakePort::default()
    };
    let (response, replay) = dispatch_resume(
        resume_request(Some(
            json!({ "type": "_mainframe.dev/item", "itemId": "never-seen" }),
        )),
        &port,
        None,
    )
    .await;

    assert_eq!(
        replay.updates.len(),
        2,
        "unknown cursor still replays everything, plus the trailing turn state"
    );
    let mainframe_types::acp::jsonrpc::JsonRpcOutcome::Result { result } = response.outcome else {
        panic!("expected a success response");
    };
    assert_eq!(result["_meta"]["_mainframe.dev"]["fullReplay"], json!(true));
}

/// Every open gate rides the replay for redelivery, oldest first, and the
/// running turn they hold closes the replay as `requires_action` with the
/// turn's own start.
#[tokio::test]
async fn open_gates_are_carried_and_report_the_turn_as_requiring_action() {
    let port = FakePort {
        pending: vec![control_request("req_1"), control_request("req_2")],
        running: true,
        started_at_ms: Some(1_700_000_000_000),
        ..FakePort::default()
    };
    let (_response, replay) = dispatch_resume(resume_request(None), &port, None).await;

    let gates: Vec<_> = replay.pending_gates.iter().map(|g| &g.request_id).collect();
    assert_eq!(gates, ["req_1", "req_2"], "every open gate is redelivered");
    let Some(SessionUpdate::StateUpdate(WireSessionState::RequiresAction(state))) =
        replay.updates.last()
    else {
        panic!(
            "the replay closes with requires_action: {:?}",
            replay.updates.last()
        );
    };
    assert_eq!(state.started_at_ms(), Some(1_700_000_000_000));
}
