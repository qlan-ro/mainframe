//! Session config options as plain ACP clients use them: the lists setup
//! replies carry, `session/set_config_option` across two active peers, the
//! requests it refuses, and changes made outside ACP.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;

use mainframe_adapter_mock::MockCliAdapter;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{FacadeServer, connect, read_until, request, spawn_facade_server};

const HAIKU: &str = "claude-haiku-4-5-20251001";
const SONNET: &str = "claude-sonnet-4-5-20251101";
const OPUS: &str = "claude-opus-4-5-20251001";

async fn mock_server() -> FacadeServer {
    spawn_facade_server(Arc::new(MockCliAdapter::default())).await
}

/// A plain client with a fresh session, and that session's id and options.
async fn new_session(facade: &FacadeServer) -> (WsClient, String, Value) {
    let (mut ws, _) = connect(facade, json!({})).await;
    let params = json!({ "cwd": facade.cwd(), "mcpServers": [] });
    let reply = request(&mut ws, 1, "session/new", params).await;
    let session = reply["result"]["sessionId"].as_str().unwrap().to_owned();
    (ws, session, reply["result"]["configOptions"].clone())
}

/// A second plain client with `session` active, and the options its resume carried.
pub(crate) async fn join(facade: &FacadeServer, session: &str) -> (WsClient, Value) {
    let (mut ws, _) = connect(facade, json!({})).await;
    let params = json!({ "sessionId": session, "cwd": facade.cwd() });
    let reply = request(&mut ws, 1, "session/resume", params).await;
    (ws, reply["result"]["configOptions"].clone())
}

fn is_config_update(frame: &Value, session: &str) -> bool {
    frame["method"] == "session/update"
        && frame["params"]["sessionId"] == session
        && frame["params"]["update"]["sessionUpdate"] == "config_option_update"
}

/// Send one `session/set_config_option`; the lists pushed to this client
/// before the reply, then the reply.
async fn set(
    ws: &mut WsClient,
    id: i64,
    session: &str,
    config: &str,
    value: Value,
) -> (Vec<Value>, Value) {
    let kind = if value.is_boolean() { "boolean" } else { "id" };
    let params = json!({ "sessionId": session, "configId": config, "type": kind, "value": value });
    ws.send_json(&json!({ "jsonrpc": "2.0", "id": id, "method": "session/set_config_option", "params": params }))
        .await;
    let mut pushed = Vec::new();
    let reply = read_until(ws, |frame| {
        if is_config_update(frame, session) {
            pushed.push(frame["params"]["update"]["configOptions"].clone());
        }
        frame["id"] == id
    })
    .await;
    (pushed, reply)
}

async fn next_update(ws: &mut WsClient, session: &str) -> Value {
    update_where(ws, session, |_| true).await
}

/// The first pushed list `wanted` accepts.
pub(crate) async fn update_where(
    ws: &mut WsClient,
    session: &str,
    wanted: impl Fn(&Value) -> bool,
) -> Value {
    let frame = read_until(ws, |frame| {
        is_config_update(frame, session) && wanted(&frame["params"]["update"]["configOptions"])
    })
    .await;
    frame["params"]["update"]["configOptions"].clone()
}

fn option<'a>(options: &'a Value, id: &str) -> Option<&'a Value> {
    options
        .as_array()?
        .iter()
        .find(|option| option["configId"] == id)
}

fn ids(options: &Value) -> Vec<&str> {
    let all = options.as_array().unwrap();
    all.iter()
        .map(|option| option["configId"].as_str().unwrap())
        .collect()
}

pub(crate) fn current<'a>(options: &'a Value, id: &str) -> &'a Value {
    &option(options, id).unwrap()["currentValue"]
}

pub(crate) fn values(options: &Value, id: &str) -> Vec<String> {
    let listed = option(options, id).unwrap()["options"].as_array().unwrap();
    listed
        .iter()
        .flat_map(|entry| match entry.get("options") {
            Some(group) => group.as_array().unwrap().clone(),
            None => vec![entry.clone()],
        })
        .map(|value| value["value"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn two_peers_follow_a_model_switch_that_invalidates_effort() {
    let facade = mock_server().await;
    let (mut a, session, created) = new_session(&facade).await;
    assert_eq!(ids(&created), ["model", "mode", "plan"], "{created}");
    assert_eq!(current(&created, "model"), "default");
    assert_eq!(values(&created, "model"), ["default", HAIKU, SONNET, OPUS]);
    assert_eq!(values(&created, "mode"), ["default", "acceptEdits", "yolo"]);
    let (mut b, resumed) = join(&facade, &session).await;
    assert_eq!(resumed, created);

    let (pushed, reply) = set(&mut a, 2, &session, "model", json!(OPUS)).await;
    let opus = reply["result"]["configOptions"].clone();
    let requester_copy = std::slice::from_ref(&opus);
    assert_eq!(
        pushed, requester_copy,
        "the requester's copy precedes its reply"
    );
    assert_eq!(current(&opus, "model"), OPUS);
    assert_eq!(
        values(&opus, "effort"),
        ["low", "medium", "high", "xhigh", "max"]
    );
    assert_eq!(current(&opus, "effort"), "medium");
    assert_eq!(next_update(&mut b, &session).await, opus);

    let (_, reply) = set(&mut b, 2, &session, "effort", json!("xhigh")).await;
    let deep = reply["result"]["configOptions"].clone();
    assert_eq!(current(&deep, "effort"), "xhigh");
    assert_eq!(next_update(&mut a, &session).await, deep);

    // Sonnet offers no xhigh; the effort falls back to the model's default.
    let (_, reply) = set(&mut a, 3, &session, "model", json!(SONNET)).await;
    let sonnet = reply["result"]["configOptions"].clone();
    assert_eq!(values(&sonnet, "effort"), ["low", "medium", "high", "max"]);
    assert_eq!(current(&sonnet, "effort"), "medium");
    assert_eq!(next_update(&mut b, &session).await, sonnet);

    // Haiku takes no effort, so a peer still showing the old list is refused.
    let (_, reply) = set(&mut a, 4, &session, "model", json!(HAIKU)).await;
    let haiku = reply["result"]["configOptions"].clone();
    assert!(option(&haiku, "effort").is_none(), "{haiku}");
    let (pushed, stale) = set(&mut b, 3, &session, "effort", json!("high")).await;
    assert_eq!(pushed, [haiku]);
    assert_eq!(stale["error"]["code"], -32602, "{stale}");
}

#[tokio::test]
async fn refused_requests_change_nothing() {
    let facade = mock_server().await;
    let (mut ws, session, created) = new_session(&facade).await;
    let (own, other) = (session.as_str(), facade.chat_id.as_str());
    #[rustfmt::skip]
    let cases = [
        ("an unknown configId", own, "temperature", "id", json!("hot"), -32602),
        ("a model not offered", own, "model", "id", json!("fixture-absent"), -32602),
        ("a mode the agent lacks", own, "mode", "id", json!("auto"), -32602),
        ("a boolean for a select", own, "model", "boolean", json!(true), -32602),
        ("an id for a boolean", own, "plan", "id", json!("on"), -32602),
        ("an unsupported type", own, "plan", "_toggle", json!(1), -32602),
        ("a mistyped value", own, "plan", "boolean", json!("yes"), -32602),
        ("a session not active here", other, "plan", "boolean", json!(true), -32002),
        ("an unknown session", "absent", "plan", "boolean", json!(true), -32002),
    ];
    for (id, (name, target, config, kind, value, code)) in (10..).zip(cases) {
        let params =
            json!({ "sessionId": target, "configId": config, "type": kind, "value": value });
        let reply = request(&mut ws, id, "session/set_config_option", params).await;
        assert_eq!(reply["error"]["code"], code, "{name}: {reply}");
        if code == -32002 {
            assert_eq!(reply["error"]["data"]["sessionId"], target, "{name}");
        }
    }
    let (_, unchanged) = join(&facade, &session).await;
    assert_eq!(unchanged, created);
}

#[tokio::test]
async fn changes_made_outside_acp_reach_every_active_peer() {
    let facade = mock_server().await;
    let (mut a, session, _) = new_session(&facade).await;
    let (mut b, _) = join(&facade, &session).await;
    let http = reqwest::Client::new();
    let patch = |path: &str, body: Value| {
        let url = facade
            .server
            .http_url(&format!("/api/chats/{session}/{path}"));
        http.patch(url).json(&body).send()
    };

    let response = patch("config", json!({ "model": OPUS, "planMode": true }))
        .await
        .unwrap();
    assert!(response.status().is_success());
    for ws in [&mut a, &mut b] {
        update_where(ws, &session, |options| {
            current(options, "model") == OPUS && current(options, "plan") == true
        })
        .await;
    }

    let response = patch("tuning", json!({ "effort": "high", "fast": true }))
        .await
        .unwrap();
    assert!(response.status().is_success());
    for ws in [&mut a, &mut b] {
        update_where(ws, &session, |options| {
            current(options, "effort") == "high" && current(options, "fast") == true
        })
        .await;
    }
}

async fn first_turn(client: &mut WsClient, session: &str) -> Value {
    client
        .send_json(&json!({
            "jsonrpc":"2.0", "id":3, "method":"session/prompt",
            "params":{"sessionId":session,"prompt":[{"type":"text","text":"First turn"}]}
        }))
        .await;
    let mut accepted = None;
    let mut live = None;
    read_until(client, |frame| {
        if frame["id"] == 3 {
            assert!(frame["result"]["messageId"].is_string(), "{frame}");
            accepted = Some(frame["result"]["messageId"].clone());
        }
        let update = &frame["params"]["update"];
        if frame["params"]["sessionId"] == session && update["sessionUpdate"] == "user_message" {
            live = Some(update["messageId"].clone());
        }
        accepted.is_some() && live.is_some()
    })
    .await;
    assert_eq!(live, accepted);
    accepted.unwrap()
}

#[tokio::test]
async fn a_state_only_rejoin_for_draft_settings_still_allows_history_on_the_same_socket() {
    let facade = spawn_facade_server(Arc::new(
        support::tool_timing_adapter::ToolTimingAdapter::default(),
    ))
    .await;
    let (creator, session, _) = new_session(&facade).await;
    drop(creator);
    let (mut client, _) = join(&facade, &session).await;
    let (_, configured) = set(&mut client, 2, &session, "mode", json!("acceptEdits")).await;
    assert_eq!(
        current(&configured["result"]["configOptions"], "mode"),
        "acceptEdits"
    );

    let message = first_turn(&mut client, &session).await;
    client
        .send_json(&json!({
            "jsonrpc":"2.0", "id":4, "method":"session/resume",
            "params":{"sessionId":session,"cwd":facade.cwd(),"replayFrom":{"type":"start"}}
        }))
        .await;
    let mut history = Vec::new();
    let reply = read_until(&mut client, |frame| {
        let update = &frame["params"]["update"];
        if frame["params"]["sessionId"] == session {
            match update["sessionUpdate"].as_str() {
                Some("user_message") => history.push(update["messageId"].clone()),
                Some("replay_complete") => history.push(json!("complete")),
                _ => {}
            }
        }
        frame["id"] == 4
    })
    .await;
    assert_eq!(history, [message, json!("complete")]);
    assert_eq!(
        current(&reply["result"]["configOptions"], "mode"),
        "acceptEdits"
    );
}
