//! A sub-agent as an ACP v2 child session, seen by a plain client: announced
//! on its parent before anything names it, its work and its gates on the
//! child, its state on both paths, and its history replayed behind its own
//! marker. A client can answer a child's requests and nothing more.

use mainframe_types::adapter::{ControlBehavior, ControlRequest};
use mainframe_types::chat::MessageContent;
use serde_json::{Value, json};

use crate::gate_support::{
    Turn, allow_once, answers_for, behaviors, choose, initialize, is_permission, is_withdrawal,
    quiet, running,
};
use crate::support::WsClient;
use crate::support::facade::{read_until, request};

const PROMPT: &str = "Find why the integration tests fail";

fn launch() -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_use", "id": "parent", "name": "Task",
        "input": { "prompt": PROMPT, "description": "Investigate the tests", "subagent_type": "Explore" } }))
    .unwrap()
}

fn child_call(id: &str) -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_use", "id": id, "name": "Read",
        "input": { "file_path": "/tmp/report" }, "parentToolUseId": "parent" }))
    .unwrap()
}

fn launch_result() -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_result", "toolUseId": "parent",
        "content": "The fixture was stale", "isError": false }))
    .unwrap()
}

fn child_gate(request_id: &str) -> ControlRequest {
    serde_json::from_value(json!({ "requestId": request_id, "toolName": "Read",
        "toolUseId": "child", "input": { "file_path": "/tmp/report" }, "suggestions": [] }))
    .unwrap()
}

fn update(frame: &Value) -> &Value {
    &frame["params"]["update"]
}

fn session(frame: &Value) -> &str {
    frame["params"]["sessionId"].as_str().unwrap_or_default()
}

fn kind(frame: &Value) -> &str {
    update(frame)["sessionUpdate"].as_str().unwrap_or_default()
}

/// Every frame up to and including the first that `wanted` accepts.
async fn frames_until(ws: &mut WsClient, wanted: impl Fn(&Value) -> bool) -> Vec<Value> {
    let mut frames = Vec::new();
    read_until(ws, |frame| {
        frames.push(frame.clone());
        wanted(frame)
    })
    .await;
    frames
}

fn position(frames: &[Value], wanted: impl Fn(&Value) -> bool) -> usize {
    frames.iter().position(wanted).expect("the frame was sent")
}

/// A running turn whose sub-agent has started one tool call.
async fn delegated() -> (Turn, String) {
    let turn = running(json!({})).await;
    let child = format!("{}/agent/parent", turn.facade.chat_id);
    turn.adapter.sink().on_message(vec![launch()], None);
    turn.adapter
        .sink()
        .on_subagent_child("parent", vec![child_call("child")]);
    (turn, child)
}

#[tokio::test]
async fn a_child_is_announced_on_its_parent_before_anything_names_it() {
    let (mut turn, child) = delegated().await;
    let chat = turn.facade.chat_id.clone();
    let frames = frames_until(&mut turn.owner, |f| update(f)["toolCallId"] == "tool:child").await;
    let launched = position(&frames, |f| update(f)["toolCallId"] == "tool:parent");
    let announced = position(&frames, |f| kind(f) == "subagent_update");
    assert!(launched < announced);
    assert_eq!(session(&frames[announced]), chat);
    assert_eq!(update(&frames[announced])["sessionId"], child.as_str());
    assert_eq!(update(&frames[announced])["state"]["state"], "running");
    assert!(frames[..announced].iter().all(|f| session(f) != child));
    let message = &frames[position(&frames, |f| kind(f) == "session_message")];
    assert_eq!(session(message), child);
    assert_eq!(update(message)["senderSessionId"], chat.as_str());
    assert_eq!(update(message)["content"][0]["text"], PROMPT);
    assert_eq!(
        session(frames.last().unwrap()),
        child,
        "the child's own call"
    );

    turn.adapter
        .sink()
        .on_tool_result(vec![launch_result()], None);
    let ended = frames_until(&mut turn.owner, |f| {
        session(f) == child && kind(f) == "state_update"
    })
    .await;
    let mirror = &ended[ended.len() - 2];
    assert_eq!(
        (session(mirror), kind(mirror)),
        (chat.as_str(), "subagent_update")
    );
    assert_eq!(
        update(mirror)["state"],
        json!({ "state": "idle", "stopReason": "end_turn" })
    );
    assert_eq!(update(ended.last().unwrap())["stopReason"], "end_turn");
}

#[tokio::test]
async fn a_child_gate_goes_out_on_the_child_and_settles_like_any_other() {
    let (mut turn, child) = delegated().await;
    turn.adapter.sink().on_permission(child_gate("perm-1"));
    let gate = read_until(&mut turn.owner, is_permission).await;
    assert_eq!(session(&gate), child);
    turn.owner.send_json(&choose(&gate, allow_once)).await;
    quiet(&mut turn.owner).await;
    assert_eq!(
        behaviors(&answers_for(&turn.adapter, "perm-1")),
        [ControlBehavior::Allow]
    );

    turn.adapter.sink().on_permission(child_gate("perm-2"));
    let gate = read_until(&mut turn.owner, is_permission).await;
    let stop = json!({ "jsonrpc": "2.0", "method": "session/cancel",
        "params": { "sessionId": turn.facade.chat_id } });
    turn.owner.send_json(&stop).await;
    let withdrawn = read_until(&mut turn.owner, is_withdrawal).await;
    assert_eq!(withdrawn["params"], json!({ "requestId": gate["id"] }));
}

#[tokio::test]
async fn a_reconnect_announces_the_child_before_redelivering_its_gate() {
    let (turn, child) = delegated().await;
    let Turn {
        facade,
        adapter,
        mut owner,
        peer,
    } = turn;
    adapter.sink().on_permission(child_gate("perm-1"));
    let gate = read_until(&mut owner, is_permission).await;
    drop((owner, peer));
    let mut back = initialize(&facade, json!({})).await;
    back.send_json(
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": facade.chat_id, "cwd": facade.cwd() } }),
    )
    .await;
    let frames = frames_until(&mut back, is_permission).await;
    let announced = position(&frames, |f| kind(f) == "subagent_update");
    let redelivered = frames.last().unwrap();
    assert_eq!(
        (session(redelivered), &redelivered["id"]),
        (child.as_str(), &gate["id"])
    );
    assert!(frames[..announced].iter().all(|f| session(f) != child));
    back.send_json(&choose(redelivered, allow_once)).await;
    quiet(&mut back).await;
    assert_eq!(
        behaviors(&answers_for(&adapter, "perm-1")),
        [ControlBehavior::Allow]
    );
}

#[tokio::test]
async fn a_replay_announces_the_child_and_closes_its_history_first() {
    let (mut turn, child) = delegated().await;
    read_until(&mut turn.owner, |f| update(f)["toolCallId"] == "tool:child").await;
    let facade = &turn.facade;
    let mut back = initialize(facade, json!({})).await;
    back.send_json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": facade.chat_id, "cwd": facade.cwd(), "replayFrom": { "type": "start" } } }))
        .await;
    let frames = frames_until(&mut back, |f| f["id"] == 1).await;
    let at = |wanted: &dyn Fn(&Value) -> bool| position(&frames, wanted);
    let announced = at(&|f| kind(f) == "subagent_update");
    let first_child = at(&|f| session(f) == child);
    let child_marker = at(&|f| session(f) == child && kind(f) == "replay_complete");
    let root_marker = at(&|f| session(f) == facade.chat_id && kind(f) == "replay_complete");
    let current = at(&|f| session(f) == child && kind(f) == "state_update");
    let root_state = at(&|f| session(f) == facade.chat_id && kind(f) == "state_update");
    assert!(announced < first_child);
    assert!(
        update(&frames[announced]).get("state").is_none(),
        "replayed, not current"
    );
    assert!(child_marker < root_marker && root_marker < current && current < root_state);
    assert_eq!(update(&frames[current])["state"], "running");
    assert_eq!(frames.last().unwrap()["id"], 1);
}

#[tokio::test]
async fn requests_naming_a_child_are_refused_and_its_cancel_is_ignored() {
    let (mut turn, child) = delegated().await;
    let cwd = turn.facade.cwd();
    let refused = [
        (
            "session/prompt",
            json!({ "sessionId": child, "prompt": [{ "type": "text", "text": "hi" }] }),
        ),
        ("session/resume", json!({ "sessionId": child, "cwd": cwd })),
        ("session/close", json!({ "sessionId": child })),
        ("session/delete", json!({ "sessionId": child })),
        (
            "session/set_title",
            json!({ "sessionId": child, "title": "renamed" }),
        ),
        (
            "session/set_config_option",
            json!({ "sessionId": child, "configId": "model", "value": "x" }),
        ),
    ];
    for (index, (method, params)) in refused.into_iter().enumerate() {
        let reply = request(&mut turn.owner, 10 + index as i64, method, params).await;
        assert_eq!(reply["error"]["code"], -32602, "{method}: {reply}");
    }
    turn.adapter.sink().on_permission(child_gate("perm-1"));
    read_until(&mut turn.owner, is_permission).await;
    let cancel =
        json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": child } });
    turn.owner.send_json(&cancel).await;
    let after = quiet(&mut turn.owner).await;
    assert!(
        !after.iter().any(is_withdrawal),
        "a child's cancel stops nothing: {after:?}"
    );
}
