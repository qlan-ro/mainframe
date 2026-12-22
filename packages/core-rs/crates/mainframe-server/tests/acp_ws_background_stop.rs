//! What a client can stop and what it learns of the stop: a child whose
//! launch it never saw, a child the turn waits on, and a stop that failed,
//! told without its details to the client that asked.

use std::sync::atomic::Ordering;

use serde_json::{Value, json};

use crate::background_support::{
    background_child, foreground_child, kind, lists, reporting, shell, update,
};
use crate::gate_support::{frames_until, initialize, quiet};
use crate::support::facade::{read_until, request};

fn offers_cancel(child: &str) -> impl Fn(&Value) -> bool + '_ {
    move |frame| {
        kind(frame) == "subagent_update"
            && update(frame)["sessionId"] == child
            && update(frame)["capabilities"] == json!({ "cancel": {} })
    }
}

fn cancel(session: &str) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } })
}

#[tokio::test]
async fn a_resume_without_history_can_still_stop_a_running_child() {
    let turn = reporting().await;
    let child = background_child(&turn);
    let mut later = initialize(&turn.facade, json!({})).await;
    let resume = json!({ "sessionId": turn.facade.chat_id, "cwd": turn.facade.cwd() });
    let resume = json!({ "jsonrpc": "2.0", "id": 1, "method": "session/resume", "params": resume });
    later.send_json(&resume).await;
    let frames = frames_until(&mut later, offers_cancel(&child)).await;
    let launch = |frame: &Value| update(frame)["toolCallId"] == "tool:parent";
    assert!(
        !frames.iter().any(launch),
        "the launch is never sent: {frames:?}"
    );
    let offer = update(frames.last().unwrap());
    let marker = &offer["_meta"]["_mainframe.dev"]["backgroundTask"];
    assert_eq!(
        marker,
        &json!({ "taskId": "a1", "kind": "agent" }),
        "{offer}"
    );
    later.send_json(&cancel(&child)).await;
    quiet(&mut later).await;
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["a1"]);
}

#[tokio::test]
async fn a_child_the_turn_waits_on_stops_through_its_session_and_is_never_listed() {
    let mut turn = reporting().await;
    let child = foreground_child(&turn);
    read_until(&mut turn.owner, offers_cancel(&child)).await;
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    turn.owner.send_json(&cancel(&child)).await;
    quiet(&mut turn.owner).await;
    assert_eq!(*turn.adapter.stopped.lock().unwrap(), ["a1"]);
}

#[tokio::test]
async fn a_refused_child_stop_is_a_notice_on_the_child_for_the_client_that_asked() {
    let mut turn = reporting().await;
    let child = background_child(&turn);
    read_until(&mut turn.owner, offers_cancel(&child)).await;
    read_until(&mut turn.peer, offers_cancel(&child)).await;
    turn.adapter.fail_stop.store(true, Ordering::SeqCst);
    turn.owner.send_json(&cancel(&child)).await;
    let frames = frames_until(&mut turn.owner, |frame| kind(frame) == "notice").await;
    let notice = frames.last().unwrap();
    assert_eq!(notice["params"]["sessionId"], child.as_str(), "{notice}");
    assert_eq!(update(notice)["severity"], "error", "{notice}");
    assert!(!notice.to_string().contains("4242"), "{notice}");
    let idle = |frame: &Value| update(frame)["state"]["state"] == "idle";
    assert!(
        !frames.iter().any(idle),
        "the child was not stopped: {frames:?}"
    );
    let seen = quiet(&mut turn.peer).await;
    assert!(
        !seen.iter().any(|frame| kind(frame) == "notice"),
        "{seen:?}"
    );
}

#[tokio::test]
async fn a_refused_terminal_stop_fails_without_its_details() {
    let mut turn = reporting().await;
    shell(&turn, "b1");
    read_until(&mut turn.owner, lists(&["b1"])).await;
    turn.adapter.fail_stop.store(true, Ordering::SeqCst);
    let cancel = json!({ "sessionId": turn.facade.chat_id, "terminalId": "b1" });
    let reply = request(&mut turn.owner, 7, "terminal/cancel", cancel).await;
    let failed = "internal error: the stop failed, and the work may still be running";
    assert_eq!(reply["error"]["message"], failed, "{reply}");
    assert_eq!(reply["error"]["code"], -32603);
    let seen = quiet(&mut turn.owner).await;
    assert!(
        !seen.iter().any(|frame| kind(frame) == "notice"),
        "{seen:?}"
    );
}
