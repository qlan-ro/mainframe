//! Shared pieces of the gate wire tests: a turn running on two connections,
//! the gates its agent raises, the answers a client sends back, and what
//! reached the agent.

use std::sync::Arc;
use std::time::Duration;

use mainframe_types::adapter::{ControlBehavior, ControlRequest, ControlResponse};
use serde_json::{Value, json};

use crate::support::WsClient;
use crate::support::facade::{
    FacadeServer, activate, read_until, request, spawn_facade_server_with,
};
use crate::support::tool_timing_adapter::ToolTimingAdapter;

pub struct Turn {
    pub facade: FacadeServer,
    pub adapter: Arc<ToolTimingAdapter>,
    pub owner: WsClient,
    pub peer: WsClient,
}

/// A turn running on a plain `owner`'s prompt, with `peer` active on the same
/// session under `peer_capabilities`, its standard client capabilities.
pub async fn running(peer_capabilities: Value) -> Turn {
    running_on(ToolTimingAdapter::default(), peer_capabilities).await
}

pub async fn running_on(adapter: ToolTimingAdapter, peer_capabilities: Value) -> Turn {
    let adapter = Arc::new(adapter);
    let facade = spawn_facade_server_with(adapter.clone(), 50).await;
    let chat = facade.chat_id.clone();
    let mut owner = initialize(&facade, json!({})).await;
    let mut peer = initialize(&facade, peer_capabilities).await;
    activate(&mut owner, &facade, &chat, 1).await;
    activate(&mut peer, &facade, &chat, 1).await;
    let prompt = json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "hi" }] });
    let accepted = request(&mut owner, 2, "session/prompt", prompt).await;
    assert!(accepted.get("result").is_some(), "{accepted}");
    Turn {
        facade,
        adapter,
        owner,
        peer,
    }
}

/// A connection that negotiated `capabilities` and nothing of Mainframe's own.
pub async fn initialize(facade: &FacadeServer, capabilities: Value) -> WsClient {
    let path = format!("/acp/{}", facade.profile);
    let mut ws = WsClient::connect(facade.server.addr, &path, None)
        .await
        .unwrap();
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 0, "method": "initialize",
        "params": { "protocolVersion": 2, "info": { "name": "gates", "version": "1" },
            "capabilities": capabilities }
    }))
    .await;
    let reply = read_until(&mut ws, |frame| frame["id"] == 0).await;
    assert!(reply.get("result").is_some(), "{reply}");
    ws
}

/// A `Bash` gate on the real tool call `toolu_1`.
pub fn bash(request_id: &str) -> ControlRequest {
    serde_json::from_value(json!({
        "requestId": request_id, "toolName": "Bash", "toolUseId": "toolu_1",
        "input": { "command": "ls" }, "suggestions": []
    }))
    .unwrap()
}

/// A provider's question with two choices, under the provider id `pick`.
pub fn question(request_id: &str) -> ControlRequest {
    serde_json::from_value(json!({
        "requestId": request_id, "toolName": "AskUserQuestion", "toolUseId": "toolu_q",
        "input": { "questions": [{ "id": "pick", "question": "Which one?",
            "options": [{ "label": "A" }, { "label": "B" }] }] },
        "suggestions": []
    }))
    .unwrap()
}

pub fn is_permission(frame: &Value) -> bool {
    frame["method"] == "session/request_permission"
}

pub fn is_form(frame: &Value) -> bool {
    frame["method"] == "elicitation/create"
}

pub fn is_withdrawal(frame: &Value) -> bool {
    frame["method"] == "$/cancel_request"
}

/// The foreground state a `session/update` reports, if it reports one.
pub fn state(frame: &Value) -> Option<&str> {
    frame["params"]["update"]["state"].as_str()
}

/// The client's `result` for `gate`.
pub fn answer(gate: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": gate["id"], "result": result })
}

/// The answer selecting the first option of `gate` that `wanted` accepts.
pub fn choose(gate: &Value, wanted: impl Fn(&Value) -> bool) -> Value {
    let options = gate["params"]["options"].as_array().unwrap();
    let option = options.iter().find(|option| wanted(option)).unwrap();
    let outcome = json!({ "outcome": "selected", "optionId": option["optionId"] });
    answer(gate, json!({ "outcome": outcome }))
}

pub fn allow_once(option: &Value) -> bool {
    option["kind"] == "allow_once"
}

/// Every frame until the socket stays quiet for 300 ms.
pub async fn quiet(ws: &mut WsClient) -> Vec<Value> {
    let mut frames = Vec::new();
    while let Ok(frame) = tokio::time::timeout(Duration::from_millis(300), ws.read_event()).await {
        frames.push(frame);
    }
    frames
}

/// Every frame up to and including the first that `wanted` accepts.
pub async fn frames_until(ws: &mut WsClient, wanted: impl Fn(&Value) -> bool) -> Vec<Value> {
    let mut frames = Vec::new();
    read_until(ws, |frame| {
        frames.push(frame.clone());
        wanted(frame)
    })
    .await;
    frames
}

pub fn position(frames: &[Value], wanted: impl Fn(&Value) -> bool) -> usize {
    frames.iter().position(wanted).expect("the frame was sent")
}

/// Every answer the agent got for `request_id`, in order.
pub fn answers_for(adapter: &ToolTimingAdapter, request_id: &str) -> Vec<ControlResponse> {
    let responses = adapter.responses.lock().unwrap();
    responses
        .iter()
        .filter(|response| response.request_id == request_id)
        .cloned()
        .collect()
}

pub fn behaviors(responses: &[ControlResponse]) -> Vec<ControlBehavior> {
    responses.iter().map(|response| response.behavior).collect()
}
