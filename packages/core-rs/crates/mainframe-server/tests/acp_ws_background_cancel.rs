//! Stopping one item of background work: only an announced item that offers
//! `cancel`, on a session active on the asking connection. The reply says the
//! stop was asked for; the item's end follows once the provider reports it.

use mainframe_types::background_task::{BackgroundTaskStatus, BackgroundWorkKind};
use mainframe_types::chat::MessageContent;
use serde_json::{Value, json};

use crate::background_support::{
    end, exited, has_state, kind, lists, reporting, shell, start, update,
};
use crate::gate_support::{Turn, frames_until, initialize, position, quiet};
use crate::support::facade::{interrupted, read_until, request};

#[tokio::test]
async fn stopping_one_terminal_leaves_the_rest() {
    let mut turn = reporting().await;
    let chat = turn.facade.chat_id.clone();
    shell(&turn, "b1");
    shell(&turn, "b2");
    read_until(&mut turn.peer, lists(&["b1", "b2"])).await;
    let cancel = json!({ "sessionId": chat, "terminalId": "b1" });
    let reply = request(&mut turn.peer, 7, "terminal/cancel", cancel.clone()).await;
    assert_eq!(reply["result"], json!({}), "{reply}");
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["b1"]);
    end(&turn, "b1", BackgroundTaskStatus::Stopped);
    let frames = frames_until(&mut turn.owner, lists(&["b2"])).await;
    let ended = update(&frames[position(&frames, exited("b1"))]);
    assert_eq!(ended.get("capabilities"), Some(&Value::Null), "{ended}");
    let again = request(&mut turn.peer, 8, "terminal/cancel", cancel).await;
    assert_eq!(again["error"]["code"], -32602, "{again}");
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["b1"]);
}

#[tokio::test]
async fn a_cancel_reaches_only_announced_work_on_a_session_active_here() {
    let mut turn = reporting().await;
    let chat = turn.facade.chat_id.clone();
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    let refused = [
        (
            "tool_call/cancel",
            json!({ "sessionId": chat, "toolCallId": "task:b9" }),
        ),
        (
            "tool_call/cancel",
            json!({ "sessionId": chat, "toolCallId": "b1" }),
        ),
        (
            "terminal/cancel",
            json!({ "sessionId": chat, "terminalId": "b9" }),
        ),
        ("terminal/cancel", json!({ "sessionId": chat })),
    ];
    for (index, (method, params)) in refused.into_iter().enumerate() {
        let reply = request(&mut turn.owner, 10 + index as i64, method, params).await;
        assert_eq!(reply["error"]["code"], -32602, "{method}: {reply}");
    }
    let mut stranger = initialize(&turn.facade, json!({})).await;
    let cancel = json!({ "sessionId": chat, "terminalId": "b1" });
    let foreign = request(&mut stranger, 1, "terminal/cancel", cancel).await;
    assert_eq!(foreign["error"]["code"], -32002, "{foreign}");
    assert!(turn.adapter.stopped.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_workflow_stops_through_the_tool_call_that_stands_for_it() {
    let mut turn = reporting().await;
    let chat = turn.facade.chat_id.clone();
    start(
        &turn,
        "w1",
        BackgroundWorkKind::Workflow,
        "use-w1",
        String::new(),
    );
    let frames = frames_until(&mut turn.owner, |f| {
        update(f)["background"] == json!([{ "type": "tool_call", "toolCallId": "task:w1" }])
    })
    .await;
    let call = update(&frames[position(&frames, |f| update(f)["toolCallId"] == "task:w1")]);
    assert_eq!(call["status"], "in_progress", "{call}");
    assert_eq!(call["capabilities"], json!({ "cancel": {} }));
    let cancel = json!({ "sessionId": chat, "toolCallId": "task:w1" });
    let reply = request(&mut turn.owner, 7, "tool_call/cancel", cancel).await;
    assert_eq!(reply["result"], json!({}), "{reply}");
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["w1"]);
    end(&turn, "w1", BackgroundTaskStatus::Stopped);
    let frames = frames_until(&mut turn.owner, |f| update(f)["background"] == json!([])).await;
    let ended = update(&frames[position(&frames, |f| update(f)["toolCallId"] == "task:w1")]);
    assert_eq!(ended["status"], "cancelled", "{ended}");
}

fn background_launch() -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_use", "id": "parent", "name": "Task",
        "input": { "prompt": "Watch the build", "description": "Watch the build",
            "subagent_type": "Explore", "run_in_background": true } }))
    .unwrap()
}

fn child_call() -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_use", "id": "child", "name": "Read",
        "input": { "file_path": "/tmp/build.log" }, "parentToolUseId": "parent" }))
    .unwrap()
}

#[tokio::test]
async fn a_child_that_offers_cancel_stops_alone_through_its_session() {
    let mut turn = reporting().await;
    let child = format!("{}/agent/parent", turn.facade.chat_id);
    turn.adapter
        .sink()
        .on_message(vec![background_launch()], None);
    turn.adapter
        .sink()
        .on_subagent_child("parent", vec![child_call()]);
    start(
        &turn,
        "a1",
        BackgroundWorkKind::Agent,
        "parent",
        String::new(),
    );
    read_until(&mut turn.owner, |f| {
        kind(f) == "subagent_update" && update(f)["capabilities"] == json!({ "cancel": {} })
    })
    .await;
    let cancel = json!({ "jsonrpc": "2.0", "method": "session/cancel",
        "params": { "sessionId": child } });
    turn.owner.send_json(&cancel).await;
    let after = quiet(&mut turn.owner).await;
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["a1"]);
    assert!(
        !after.iter().any(has_state("idle")),
        "the root's turn goes on: {after:?}"
    );
}

fn said(text: &str) -> MessageContent {
    serde_json::from_value(json!({ "type": "text", "text": text })).unwrap()
}

fn cancel(turn: &Turn) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/cancel",
        "params": { "sessionId": turn.facade.chat_id } })
}

/// The turn's last words, then its `idle(cancelled)` still listing the
/// shell, whose own end comes later. A second cancel finds no turn to stop.
#[tokio::test]
async fn cancelling_the_turn_leaves_listed_work_running() {
    let mut turn = reporting().await;
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    turn.owner.send_json(&cancel(&turn)).await;
    quiet(&mut turn.owner).await;
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["turn"]);
    turn.adapter
        .sink()
        .on_message(vec![said("last words")], None);
    turn.adapter.sink().on_result(interrupted());
    let frames = frames_until(&mut turn.owner, has_state("idle")).await;
    assert!(frames.iter().any(|f| f.to_string().contains("last words")));
    let idle = update(frames.last().unwrap());
    assert_eq!(idle["stopReason"], "cancelled", "{idle}");
    let listed = json!([{ "type": "terminal", "terminalId": "b1" }]);
    assert_eq!(idle["background"], listed);
    turn.owner.send_json(&cancel(&turn)).await;
    let again = quiet(&mut turn.owner).await;
    assert!(!again.iter().any(has_state("idle")), "{again:?}");
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["turn"]);
    end(&turn, "b1", BackgroundTaskStatus::Completed);
    let frames = frames_until(&mut turn.owner, lists(&[])).await;
    assert!(frames.iter().any(exited("b1")), "{frames:?}");
    assert!(turn.adapter.stopped.lock().unwrap().is_empty());
}

/// Where a cancel leaves listed work running, a close stops it with the turn,
/// and the turn's `idle(cancelled)` goes out before the close's reply.
#[tokio::test]
async fn closing_stops_the_listed_work_a_cancel_leaves_running() {
    let mut turn = reporting().await;
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    let close = json!({ "jsonrpc": "2.0", "id": 9, "method": "session/close",
        "params": { "sessionId": turn.facade.chat_id } });
    turn.owner.send_json(&close).await;
    quiet(&mut turn.owner).await;
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["b1"]);
    assert_eq!(*turn.adapter.interrupts.lock().unwrap(), ["everything"]);
    turn.adapter.sink().on_result(interrupted());
    let frames = frames_until(&mut turn.owner, |f| f["id"] == 9).await;
    assert_eq!(frames.last().unwrap()["result"], json!({}));
    let idle = update(&frames[position(&frames, has_state("idle"))]);
    assert_eq!(idle["stopReason"], "cancelled", "{idle}");
}
