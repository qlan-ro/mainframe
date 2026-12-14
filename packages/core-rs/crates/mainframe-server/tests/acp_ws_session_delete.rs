//! `session/delete`: a soft delete that stops the session on every
//! connection, and leaves it untouched when it will not stop.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_adapter_mock::MockCliAdapter;
use serde_json::{Value, json};
use support::WsClient;
use support::facade::{
    FacadeServer, activate, connect, interrupted, permission, read_until, request,
    spawn_facade_server, spawn_facade_server_with,
};
use support::tool_timing_adapter::ToolTimingAdapter;

fn prompt(session: &str) -> Value {
    json!({ "sessionId": session, "prompt": [{ "type": "text", "text": "hi" }] })
}

fn session(id: &str) -> Value {
    json!({ "sessionId": id })
}

async fn listed(ws: &mut WsClient, id: i64, chat: &str) -> bool {
    let reply = request(ws, id, "session/list", json!({})).await;
    let sessions = reply["result"]["sessions"].as_array().unwrap().clone();
    sessions.iter().any(|s| s["sessionId"] == chat)
}

async fn stored(facade: &FacadeServer, chat: &str) -> bool {
    let id = chat.to_string();
    let db = &facade.server.ctx.core.db;
    db.call(move |d| d.chats.get(&id)).await.unwrap().is_some()
}

async fn quiet(ws: &mut WsClient) -> Vec<Value> {
    let mut frames = Vec::new();
    while let Ok(frame) = tokio::time::timeout(Duration::from_millis(300), ws.read_event()).await {
        frames.push(frame);
    }
    frames
}

/// The side-band socket a desktop window or a phone keeps for its session
/// list, subscribed to no chat.
async fn list_watcher(facade: &FacadeServer) -> WsClient {
    let mut ws = WsClient::connect(facade.server.addr, "/", None)
        .await
        .unwrap();
    ws.wait_for("connection.ready").await;
    ws
}

/// The chats a list watcher heard end, until it goes quiet.
async fn ended(ws: &mut WsClient) -> Vec<Value> {
    let frames = quiet(ws).await.into_iter();
    frames
        .filter(|frame| frame["type"] == "chat.ended")
        .map(|frame| frame["chatId"].clone())
        .collect()
}

/// Closing or detaching a session leaves it in every list; deleting it drops
/// it from the lists of windows and phones that never subscribed to it.
#[tokio::test]
async fn a_deleted_session_leaves_every_session_list_but_a_closed_one_stays() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let (mut window, mut phone) = (list_watcher(&facade).await, list_watcher(&facade).await);
    let (mut ws, _) = connect(&facade, json!({})).await;

    activate(&mut ws, &facade, &chat, 1).await;
    let detach = json!({
        "jsonrpc": "2.0", "method": "_mainframe.dev/session_detach", "params": session(&chat),
    });
    ws.send_json(&detach).await;
    activate(&mut ws, &facade, &chat, 2).await;
    let closed = request(&mut ws, 3, "session/close", session(&chat)).await;
    assert_eq!(closed["result"], json!({}), "{closed}");
    assert!(ended(&mut window).await.is_empty());
    assert!(ended(&mut phone).await.is_empty());

    let deleted = request(&mut ws, 4, "session/delete", session(&chat)).await;
    assert_eq!(deleted["result"], json!({}));
    assert_eq!(ended(&mut window).await, [json!(chat)]);
    assert_eq!(ended(&mut phone).await, [json!(chat)]);
}

#[tokio::test]
async fn a_session_deleted_from_another_connection_is_gone_for_every_operation() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let (mut owner, init) = connect(&facade, json!({})).await;
    assert_eq!(init["capabilities"]["session"]["delete"], json!({}));
    activate(&mut owner, &facade, &chat, 1).await;
    let (mut other, _) = connect(&facade, json!({})).await;

    let deleted = request(&mut other, 1, "session/delete", session(&chat)).await;
    assert_eq!(deleted["result"], json!({}));

    let refused = request(&mut owner, 2, "session/prompt", prompt(&chat)).await;
    assert_eq!(refused["error"]["code"], json!(-32002));
    assert!(!listed(&mut other, 2, &chat).await);
    let resume = json!({ "sessionId": chat, "cwd": facade.cwd() });
    let resumed = request(&mut other, 3, "session/resume", resume).await;
    assert_eq!(resumed["error"]["code"], json!(-32002));
    assert_eq!(resumed["error"]["data"], session(&chat));
    let titled = json!({ "sessionId": chat, "title": "late" });
    let renamed = request(&mut other, 4, "session/set_title", titled).await;
    assert_eq!(renamed["error"]["code"], json!(-32002));
    assert!(!stored(&facade, &chat).await);
}

#[tokio::test]
async fn deleting_again_an_unknown_or_another_profiles_session_changes_nothing() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let foreign = facade
        .add_chat(&facade.project_id, "other-cli", false)
        .await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let mut watcher = list_watcher(&facade).await;

    for (id, target) in [
        (1, chat.as_str()),
        (2, chat.as_str()),
        (3, "missing"),
        (4, &foreign),
    ] {
        let reply = request(&mut ws, id, "session/delete", session(target)).await;
        assert_eq!(reply["result"], json!({}), "{target}: {reply}");
    }
    assert!(
        stored(&facade, &foreign).await,
        "another profile's session stays"
    );
    assert_eq!(
        ended(&mut watcher).await,
        [json!(chat)],
        "only the first delete ends a session in the lists"
    );
    let malformed = request(&mut ws, 5, "session/delete", json!({})).await;
    assert_eq!(malformed["error"]["code"], json!(-32602));
}

#[tokio::test]
async fn a_side_session_is_refused_on_its_own_and_goes_with_its_parent() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let manager = &facade.server.ctx.chat.chat_manager;
    let side = manager.open_side_chat(&chat).await.unwrap().id;
    let (mut ws, _) = connect(&facade, json!({})).await;

    let refused = request(&mut ws, 1, "session/delete", session(&side)).await;
    assert_eq!(refused["error"]["code"], json!(-32602), "{refused}");
    assert!(stored(&facade, &side).await);

    let deleted = request(&mut ws, 2, "session/delete", session(&chat)).await;
    assert_eq!(deleted["result"], json!({}));
    assert!(
        !stored(&facade, &side).await,
        "the side session went with its parent"
    );
}

/// Both peers lose their open request and see the cancelled turn end; the
/// reply waits for that end.
#[tokio::test]
async fn deleting_a_running_session_withdraws_every_peers_gate_and_waits_for_the_turn() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server_with(adapter.clone(), 50).await;
    let chat = facade.chat_id.clone();
    let (mut owner, _) = connect(&facade, json!({})).await;
    let (mut peer, _) = connect(&facade, json!({})).await;
    activate(&mut owner, &facade, &chat, 1).await;
    activate(&mut peer, &facade, &chat, 1).await;
    let accepted = request(&mut owner, 2, "session/prompt", prompt(&chat)).await;
    assert!(accepted.get("result").is_some(), "{accepted}");
    adapter.sink().on_permission(permission("perm-1"));
    let is_gate = |f: &Value| f["method"] == "session/request_permission";
    let (owner_gate, peer_gate) = (
        read_until(&mut owner, is_gate).await,
        read_until(&mut peer, is_gate).await,
    );

    let delete =
        json!({ "jsonrpc": "2.0", "id": 3, "method": "session/delete", "params": session(&chat) });
    peer.send_json(&delete).await;
    for (ws, gate) in [(&mut owner, &owner_gate), (&mut peer, &peer_gate)] {
        let withdrawn = read_until(ws, |f| f["method"] == "$/cancel_request" || f["id"] == 3).await;
        assert_eq!(
            withdrawn["params"],
            json!({ "requestId": gate["id"] }),
            "{withdrawn}"
        );
    }
    let early = quiet(&mut peer).await;
    assert!(
        early.iter().all(|f| f["id"] != 3),
        "delete replied while the turn ran: {early:?}"
    );

    adapter.sink().on_result(interrupted());
    let mut idle_before_reply = false;
    let reply = read_until(&mut peer, |f| {
        idle_before_reply |= f["params"]["update"]["state"] == "idle";
        f["id"] == 3
    })
    .await;
    assert_eq!(reply["result"], json!({}));
    assert!(
        idle_before_reply,
        "the turn's end goes out before the delete reply"
    );
    read_until(&mut owner, |f| f["params"]["update"]["state"] == "idle").await;
    let refused = request(&mut owner, 4, "session/prompt", prompt(&chat)).await;
    assert_eq!(refused["error"]["code"], json!(-32002));
}

/// A refused stop leaves the session stored, listed and active on its
/// connection; a retry once it stops deletes it.
#[tokio::test]
async fn a_delete_whose_session_will_not_stop_keeps_it_active_until_a_retry() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server_with(adapter.clone(), 50).await;
    let chat = facade.chat_id.clone();
    let (mut owner, _) = connect(&facade, json!({})).await;
    let (mut other, _) = connect(&facade, json!({})).await;
    let mut watcher = list_watcher(&facade).await;
    activate(&mut owner, &facade, &chat, 1).await;
    request(&mut owner, 2, "session/prompt", prompt(&chat)).await;
    adapter.sink().on_result(interrupted());
    read_until(&mut owner, |f| f["params"]["update"]["state"] == "idle").await;
    adapter.fail_stop.store(true, Ordering::SeqCst);

    let failed = request(&mut other, 1, "session/delete", session(&chat)).await;
    assert_eq!(failed["error"]["code"], json!(-32603), "{failed}");
    assert!(listed(&mut other, 2, &chat).await);
    assert!(stored(&facade, &chat).await);
    assert!(
        ended(&mut watcher).await.is_empty(),
        "a refused delete leaves the lists alone"
    );
    let prompted = request(&mut owner, 3, "session/prompt", prompt(&chat)).await;
    assert!(
        prompted.get("result").is_some(),
        "the session stays active: {prompted}"
    );

    adapter.fail_stop.store(false, Ordering::SeqCst);
    let retry =
        json!({ "jsonrpc": "2.0", "id": 3, "method": "session/delete", "params": session(&chat) });
    other.send_json(&retry).await;
    adapter.sink().on_result(interrupted());
    let deleted = read_until(&mut other, |f| f["id"] == 3).await;
    assert_eq!(deleted["result"], json!({}));
    assert!(!stored(&facade, &chat).await);
    assert_eq!(ended(&mut watcher).await, [json!(chat)]);
    let refused = request(&mut owner, 4, "session/prompt", prompt(&chat)).await;
    assert_eq!(refused["error"]["code"], json!(-32002));
}
