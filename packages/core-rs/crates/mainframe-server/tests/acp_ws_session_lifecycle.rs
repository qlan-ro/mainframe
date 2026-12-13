//! Which sessions a connection may drive, and what `session/close` releases.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_mock::MockCliAdapter;
use mainframe_chat::chat_surface::ChatSurface;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{
    FacadeServer, activate, connect, read_until, request, revision_event, spawn_facade_server,
    spawn_facade_server_with,
};
use support::tool_timing_adapter::ToolTimingAdapter;

fn prompt(session: &str) -> Value {
    json!({ "sessionId": session, "prompt": [{ "type": "text", "text": "hi" }] })
}

async fn next_frame(ws: &mut WsClient) -> Value {
    tokio::time::timeout(Duration::from_secs(5), ws.read_event())
        .await
        .expect("a frame arrives")
}

/// Pushes a revision for `session` and asserts it reaches nothing on `ws`.
async fn assert_unsubscribed(ws: &mut WsClient, facade: &FacadeServer, session: &str) {
    let hub = &facade.server.ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision_event(session, "after"));
    let frame = tokio::time::timeout(Duration::from_millis(200), ws.read_event()).await;
    assert!(frame.is_err(), "an inactive session sent {frame:?}");
}

/// Resume requests that must fail, each with its expected error code.
fn resume_refusals(
    chat: &str,
    foreign: &str,
    cwd: &str,
    elsewhere: &str,
) -> Vec<(&'static str, Value, i64)> {
    let server = json!({ "name": "x", "command": "/bin/true", "args": [], "env": [] });
    let retired = json!({ "type": "item", "itemId": "m1" });
    let revision = json!({ "type": "_mainframe.dev/revision", "epoch": "e", "revision": 1 });
    let at = |extra: Value| {
        let mut params = json!({ "sessionId": chat, "cwd": cwd });
        params
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        params
    };
    vec![
        ("another cwd", at(json!({ "cwd": elsewhere })), -32602),
        ("a relative cwd", at(json!({ "cwd": "relative" })), -32602),
        (
            "an MCP server",
            at(json!({ "mcpServers": [server] })),
            -32602,
        ),
        (
            "a retired cursor",
            at(json!({ "replayFrom": retired })),
            -32602,
        ),
        (
            "an unnegotiated cursor",
            at(json!({ "replayFrom": revision })),
            -32602,
        ),
        (
            "another adapter's chat",
            at(json!({ "sessionId": foreign })),
            -32002,
        ),
    ]
}

#[tokio::test]
async fn resume_refuses_setups_and_sessions_this_connection_cannot_use() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let foreign = facade
        .add_chat(&facade.project_id, "other-cli", false)
        .await;
    let elsewhere = tempfile::tempdir().unwrap();
    let elsewhere = elsewhere.path().to_string_lossy().into_owned();
    let cases = resume_refusals(&chat, &foreign, &facade.cwd(), &elsewhere);
    let (mut ws, _) = connect(&facade, json!({})).await;
    for (id, (name, params, code)) in (1..).zip(cases) {
        let frame =
            json!({ "jsonrpc": "2.0", "id": id, "method": "session/resume", "params": params });
        ws.send_json(&frame).await;
        let reply = next_frame(&mut ws).await;
        assert_eq!(
            reply["id"],
            json!(id),
            "{name} sent a frame before its reply: {reply}"
        );
        assert_eq!(reply["error"]["code"], json!(code), "{name}: {reply}");
    }
    let refused = request(&mut ws, 50, "session/prompt", prompt(&chat)).await;
    assert_eq!(refused["error"]["code"], json!(-32002));
}

#[tokio::test]
async fn an_inactive_session_refuses_prompts_and_ignores_cancels() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let (mut ws, _) = connect(&facade, json!({})).await;
    let cancel =
        json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": chat } });
    ws.send_json(&cancel).await;
    let frame =
        json!({ "jsonrpc": "2.0", "id": 1, "method": "session/prompt", "params": prompt(&chat) });
    ws.send_json(&frame).await;

    let reply = next_frame(&mut ws).await;
    assert_eq!(
        reply["id"],
        json!(1),
        "the cancel must send nothing: {reply}"
    );
    assert_eq!(reply["error"]["code"], json!(-32002));
    assert_eq!(reply["error"]["data"], json!({ "sessionId": chat }));
    assert_unsubscribed(&mut ws, &facade, &chat).await;
}

#[tokio::test]
async fn closing_an_idle_session_ends_its_membership_and_repeats_harmlessly() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let (mut ws, _) = connect(&facade, json!({})).await;
    activate(&mut ws, &facade, &chat, 1).await;

    let closed = request(&mut ws, 2, "session/close", json!({ "sessionId": chat })).await;
    assert_eq!(closed["result"], json!({}));
    assert_unsubscribed(&mut ws, &facade, &chat).await;
    let refused = request(&mut ws, 3, "session/prompt", prompt(&chat)).await;
    assert_eq!(refused["error"]["code"], json!(-32002));

    let again = request(&mut ws, 4, "session/close", json!({ "sessionId": chat })).await;
    assert_eq!(again["result"], json!({}));
    let unknown = request(
        &mut ws,
        5,
        "session/close",
        json!({ "sessionId": "missing" }),
    )
    .await;
    assert_eq!(unknown["result"], json!({}));
    let malformed = request(&mut ws, 6, "session/close", json!({})).await;
    assert_eq!(malformed["error"]["code"], json!(-32602));
    activate(&mut ws, &facade, &chat, 7).await;
}

fn permission(request_id: &str) -> mainframe_types::adapter::ControlRequest {
    serde_json::from_value(json!({
        "requestId": request_id, "toolName": "Bash", "toolUseId": "tool:1",
        "input": { "command": "ls" }, "suggestions": []
    }))
    .unwrap()
}

fn interrupted() -> mainframe_types::adapter::SessionResult {
    serde_json::from_value(json!({
        "subtype": "interrupted", "total_cost_usd": 0.0,
        "usage": { "input_tokens": 1, "output_tokens": 1 }
    }))
    .unwrap()
}

/// Close withdraws the open permission request, then replies only after the
/// interrupted turn has reported its end.
#[tokio::test]
async fn closing_a_running_session_withdraws_its_gate_and_waits_for_the_turn() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server_with(adapter.clone(), 50).await;
    let chat = facade.chat_id.clone();
    let (mut ws, _) = connect(&facade, json!({})).await;
    activate(&mut ws, &facade, &chat, 1).await;
    let accepted = request(&mut ws, 2, "session/prompt", prompt(&chat)).await;
    assert!(accepted.get("result").is_some(), "{accepted}");
    adapter.sink().on_permission(permission("perm-1"));
    let gate = read_until(&mut ws, |f| f["method"] == "session/request_permission").await;

    let close = json!({ "jsonrpc": "2.0", "id": 3, "method": "session/close", "params": { "sessionId": chat } });
    ws.send_json(&close).await;
    let withdrawn = read_until(&mut ws, |f| {
        f["method"] == "$/cancel_request" || f["id"] == 3
    })
    .await;
    assert_eq!(
        withdrawn["params"],
        json!({ "requestId": gate["id"] }),
        "{withdrawn}"
    );
    let early = tokio::time::timeout(Duration::from_millis(300), async {
        read_until(&mut ws, |f| f["id"] == 3).await
    })
    .await;
    assert!(
        early.is_err(),
        "close replied while the turn ran: {early:?}"
    );

    adapter.sink().on_result(interrupted());
    let mut idle_before_reply = false;
    let reply = read_until(&mut ws, |f| {
        idle_before_reply |= f["params"]["update"]["state"] == "idle";
        f["id"] == 3
    })
    .await;
    assert_eq!(reply["result"], json!({}));
    assert!(
        idle_before_reply,
        "the turn's end goes out before the close reply"
    );
}

/// A resume sent right behind a close, while the close waits for the turn,
/// opens the session again: the close leaves the resume's claim alone.
#[tokio::test]
async fn a_resume_right_behind_a_close_reopens_the_session() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server_with(adapter.clone(), 50).await;
    let chat = facade.chat_id.clone();
    let (mut ws, _) = connect(&facade, json!({})).await;
    activate(&mut ws, &facade, &chat, 1).await;
    let accepted = request(&mut ws, 2, "session/prompt", prompt(&chat)).await;
    assert!(accepted.get("result").is_some(), "{accepted}");

    let close = json!({ "jsonrpc": "2.0", "id": 3, "method": "session/close", "params": { "sessionId": chat } });
    let resume = json!({ "jsonrpc": "2.0", "id": 4, "method": "session/resume",
        "params": { "sessionId": chat, "cwd": facade.cwd() } });
    ws.send_json(&close).await;
    ws.send_json(&resume).await;
    // Answered inline once the socket loop is past the resume's claim.
    let probe = request(&mut ws, 5, "_mainframe.dev/no_such_method", json!({})).await;
    assert_eq!(probe["error"]["code"], json!(-32601));

    adapter.sink().on_result(interrupted());
    let closed = read_until(&mut ws, |f| f["id"] == 3).await;
    assert_eq!(closed["result"], json!({}));
    let resumed = read_until(&mut ws, |f| f["id"] == 4).await;
    assert!(resumed.get("result").is_some(), "{resumed}");
    let hub = &facade.server.ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision_event(&chat, "reopened"));
    read_until(&mut ws, |f| {
        f["method"] == "session/update" && f.to_string().contains("reopened")
    })
    .await;
}
