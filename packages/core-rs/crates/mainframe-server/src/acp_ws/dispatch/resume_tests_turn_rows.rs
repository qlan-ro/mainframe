//! Turn rows through `start_resume` (#467): a connection that opted in gets
//! its snapshot as stamped rows, a reconnect with a revision cursor only the
//! changed items, and live turn updates; a connection that did not opt in
//! gets the item stream it always got.

use std::io::Read;

use base64::Engine as _;
use mainframe_acp::encoder::encode_containers;
use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent, TurnStopReason};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::display::DisplayMessage;

use super::*;

struct Port {
    messages: Vec<DisplayMessage>,
    running: bool,
    pending: Option<ControlRequest>,
}

impl ResumePort for Port {
    fn resume_snapshot<'a>(&'a self, _session_id: &'a str) -> BoxFuture<'a, ResumeSnapshot> {
        let snapshot = ResumeSnapshot {
            messages: self.messages.clone(),
            streaming: None,
            pending: self.pending.clone(),
        };
        Box::pin(async move { snapshot })
    }

    fn is_running(&self, _session_id: &str) -> bool {
        self.running
    }
}

fn message(id: &str, kind: &str, content: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "chat-1", "type": kind, "timestamp": "t", "content": content,
    }))
    .unwrap()
}

fn tool(id: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "Bash", "input": {}, "category": "default",
        "result": {"content": "ok", "isError": false}})
}

/// Two prompted turns; the second runs a sub-agent with five steps.
fn transcript() -> Vec<DisplayMessage> {
    let steps: Vec<_> = (0..5).map(|i| tool(&format!("step-{i}"))).collect();
    vec![
        message("u1", "user", json!([{"type": "text", "text": "one"}])),
        message("a1", "assistant", json!([tool("t1"), {"type": "text", "text": "done"}])),
        message("u2", "user", json!([{"type": "text", "text": "two"}])),
        message(
            "a2",
            "assistant",
            json!([{"type":"task_group","agentId":"task","taskArgs":{},"calls":steps}]),
        ),
    ]
}

fn gate() -> ControlRequest {
    ControlRequest {
        request_id: "req-1".to_string(),
        tool_use_id: "step-4".to_string(),
        tool_name: "Bash".to_string(),
        input: Default::default(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn port(running: bool, pending: Option<ControlRequest>) -> Arc<Port> {
    Arc::new(Port {
        messages: transcript(),
        running,
        pending,
    })
}

fn methods(frames: &[Value]) -> Vec<String> {
    frames
        .iter()
        .map(|frame| match frame["method"].as_str() {
            Some(method) => method.to_string(),
            None => "reply".to_string(),
        })
        .collect()
}

fn item_ids(items: &Value) -> Vec<String> {
    items
        .as_array()
        .unwrap()
        .iter()
        .map(|item| {
            item["messageId"]
                .as_str()
                .or(item["toolCallId"].as_str())
                .unwrap()
                .to_string()
        })
        .collect()
}

#[tokio::test]
async fn a_turn_rows_client_gets_whole_stamped_rows_and_an_item_client_the_same_frames() {
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, items, mut items_rx) = hub.register("mock-cli".to_string());
    let (_, rows, mut rows_rx) = hub.register("mock-cli".to_string());
    rows.mark_turn_rows_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &items, port(true, Some(gate())));
    let item_frames = drain(&mut items_rx).await;
    start_resume(resume_request(2, "chat-1"), &ctx, &rows, port(true, Some(gate())));
    let row_frames = drain(&mut rows_rx).await;

    // The item client: the pure resume's updates, one frame each, as before.
    let (_, expected) = mainframe_acp::dispatch_resume(
        resume_request(1, "chat-1"),
        port(true, Some(gate())).as_ref(),
        None,
    )
    .await;
    let sent: Vec<Value> = item_frames
        .iter()
        .filter(|frame| frame["method"] == "session/update")
        .map(|frame| frame["params"]["update"].clone())
        .collect();
    assert_eq!(Value::Array(sent.clone()), serde_json::to_value(&expected.updates).unwrap());
    assert!(
        !methods(&item_frames)
            .iter()
            .any(|method| method.contains("turn_")),
        "{item_frames:?}"
    );

    // The rows client: one snapshot, then the closing state, gate and queue.
    assert_eq!(
        methods(&row_frames),
        [
            "reply",
            "_mainframe.dev/turn_rows",
            "session/update",
            "session/request_permission",
            "_mainframe.dev/queue_state",
            "_mainframe.dev/replay_complete",
        ]
    );
    let params = &row_frames[1]["params"];
    assert_eq!(params["replace"], true);
    let snapshot = params["rows"].as_array().unwrap();
    assert_eq!(snapshot.len(), 2);
    assert_eq!(snapshot[0]["turnId"], "turn:u1");
    assert_eq!(snapshot[0]["origin"], "prompt");
    assert_eq!(
        snapshot[0]["state"],
        json!({"phase": "ended", "needsYou": false})
    );
    assert_eq!(
        snapshot[1]["state"],
        json!({"phase": "running", "needsYou": true})
    );
    assert_eq!(
        item_ids(&snapshot[1]["items"]),
        [
            "message:0:top:u2",
            "tool:task",
            "tool:step-2",
            "tool:step-3",
            "tool:step-4"
        ]
    );
    assert_eq!(
        snapshot[1]["items"][1]["_meta"]["_mainframe.dev"]["subagentEarlierSteps"],
        true
    );
    // The first row's items are the item client's frames for that turn.
    let first_turn: Vec<Value> = sent
        .iter()
        .filter(|update| update["_meta"]["_mainframe.dev"]["turn"]["id"] == "turn:u1")
        .cloned()
        .collect();
    assert_eq!(snapshot[0]["items"], Value::Array(first_turn));
}

fn inflate(data: &str) -> Value {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .unwrap();
    let mut text = String::new();
    flate2::read::ZlibDecoder::new(bytes.as_slice())
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

#[tokio::test]
async fn a_compressed_rows_snapshot_carries_the_same_rows_in_batches() {
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, plain, mut plain_rx) = hub.register("mock-cli".to_string());
    plain.mark_turn_rows_opted_in();
    let (_, packed, mut packed_rx) = hub.register("mock-cli".to_string());
    packed.mark_turn_rows_opted_in();
    packed.mark_compressed_replay_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &plain, port(false, None));
    let plain_frames = drain(&mut plain_rx).await;
    start_resume(resume_request(2, "chat-1"), &ctx, &packed, port(false, None));
    let packed_frames = drain(&mut packed_rx).await;
    let rows = &plain_frames[1]["params"]["rows"];
    let batches = packed_frames[1]["params"]["batches"].as_array().unwrap();
    let mut decoded = Vec::new();
    for batch in batches {
        decoded.extend(
            inflate(batch["data"].as_str().unwrap())
                .as_array()
                .unwrap()
                .clone(),
        );
    }
    assert_eq!(&Value::Array(decoded), rows);
    assert!(packed_frames[1]["params"]["rows"].is_null());
}

#[tokio::test]
async fn a_reconnect_with_a_revision_cursor_sends_only_the_changed_items() {
    let ctx = AppCtx::test_ctx();
    let (_, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    connection.mark_turn_rows_opted_in();
    connection.mark_revision_cursors_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &connection, port(false, None));
    let first = drain(&mut rx).await;
    let cursor = first[0]["result"]["_meta"]["_mainframe.dev"]["cursor"].clone();
    assert!(cursor["epoch"].is_string(), "{first:?}");

    let mut later = transcript();
    later.push(message(
        "a3",
        "assistant",
        json!([{"type": "text", "text": "finished"}]),
    ));
    let mut request = resume_request(2, "chat-1");
    request.params.as_mut().unwrap()["replayFrom"] =
        json!({"type": "revision", "epoch": cursor["epoch"], "revision": cursor["revision"]});
    let changed = Arc::new(Port {
        messages: later.clone(),
        running: false,
        pending: None,
    });
    start_resume(request, &ctx, &connection, changed);
    let second = drain(&mut rx).await;
    assert_eq!(
        methods(&second),
        [
            "reply",
            "session/update",
            "session/update",
            "_mainframe.dev/turn_update",
            "_mainframe.dev/queue_state",
            "_mainframe.dev/replay_complete",
        ],
        "{second:?}"
    );
    assert_eq!(
        second[1]["params"]["update"]["messageId"],
        "message:0:top:a3"
    );
    assert_eq!(second[2]["params"]["update"]["sessionUpdate"], "state_update");
    assert_eq!(
        second[3]["params"],
        json!({"sessionId": "chat-1", "turnId": "turn:u2",
            "state": {"phase": "ended", "needsYou": false}})
    );
    // Exactly what the changed transcript holds that the first replay lacked.
    let full = encode_containers(&later, None);
    assert!(full.iter().flatten().any(|item| item.id() == "message:0:top:a3"));
}

fn turn_updates(frames: &[Value]) -> Vec<Value> {
    frames
        .iter()
        .filter(|frame| frame["method"] == "_mainframe.dev/turn_update")
        .map(|frame| frame["params"]["state"].clone())
        .collect()
}

#[tokio::test]
async fn live_turn_updates_reach_only_a_turn_rows_client() {
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, items, mut items_rx) = hub.register("mock-cli".to_string());
    let (_, rows, mut rows_rx) = hub.register("mock-cli".to_string());
    rows.mark_turn_rows_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &items, port(false, None));
    start_resume(resume_request(2, "chat-1"), &ctx, &rows, port(false, None));
    drain(&mut items_rx).await;
    drain(&mut rows_rx).await;

    let chat_id = "chat-1".to_string();
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnStarted {
        chat_id: chat_id.clone(),
        started_at_ms: Some(1),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: chat_id.clone(),
        request: gate(),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: chat_id.clone(),
        request_id: "req-1".to_string(),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnFinished {
        chat_id,
        stop_reason: TurnStopReason::Completed,
    });
    hub.flush_connection(&items);
    hub.flush_connection(&rows);
    let item_frames = drain(&mut items_rx).await;
    let row_frames = drain(&mut rows_rx).await;
    assert!(turn_updates(&item_frames).is_empty(), "{item_frames:?}");
    assert_eq!(
        turn_updates(&row_frames),
        [
            json!({"phase": "running", "needsYou": false}),
            json!({"phase": "running", "needsYou": true}),
            json!({"phase": "running", "needsYou": false}),
            json!({"phase": "ended", "end": "finished", "needsYou": false}),
        ]
    );
    let turn_ids: Vec<_> = row_frames
        .iter()
        .filter(|frame| frame["method"] == "_mainframe.dev/turn_update")
        .map(|frame| frame["params"]["turnId"].clone())
        .collect();
    assert!(turn_ids.iter().all(|id| id == "turn:u2"), "{turn_ids:?}");
    // Apart from the turn updates, both clients got the same frames.
    let without = |frames: &[Value]| -> Vec<Value> {
        frames
            .iter()
            .filter(|frame| frame["method"] != "_mainframe.dev/turn_update")
            .cloned()
            .collect()
    };
    assert_eq!(without(&row_frames), without(&item_frames));
}
