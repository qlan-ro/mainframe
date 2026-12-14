//! Prompts and the agent's open requests on one session: a Stop withdraws
//! both on every device; a Stop, close or delete the agent refuses withdraws
//! only the prompts, leaves the requests answerable and holds nothing up; a
//! sub-agent's question goes with its root.

use std::sync::atomic::Ordering;
use std::time::Instant;

use mainframe_acp::ClientOptions;
use mainframe_types::adapter::{ControlBehavior, ControlRequest};
use mainframe_types::chat::MessageContent;
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tokio::sync::broadcast::Receiver;

use super::cancel_tests::{cancel, withdrawn};
use super::close_tests::{close, inline_code};
use super::delete_tests::delete;
use super::tests::{Client, Session, answered_with, prompt};
use crate::acp_ws::turn_end::TURN_END_TIMEOUT;

pub(super) const PERMISSION: &str = "session/request_permission";
const FORM: &str = "elicitation/create";
const WITHDRAWAL: &str = "$/cancel_request";

pub(super) fn method(name: &str) -> impl Fn(&Value) -> bool + '_ {
    move |frame: &Value| frame["method"] == name
}

fn request(value: Value) -> ControlRequest {
    serde_json::from_value(value).unwrap()
}

fn question(request_id: &str) -> ControlRequest {
    request(json!({
        "requestId": request_id, "toolName": "AskUserQuestion", "toolUseId": "toolu_q",
        "input": { "questions": [{ "id": "pick", "question": "Which one?",
            "options": [{ "label": "A" }, { "label": "B" }] }] },
        "suggestions": [],
    }))
}

pub(super) fn bash(request_id: &str) -> ControlRequest {
    request(json!({
        "requestId": request_id, "toolName": "Bash", "toolUseId": "toolu_b",
        "input": { "command": "ls" }, "suggestions": [],
    }))
}

/// The answer selecting the first option of `gate` that `wanted` accepts.
pub(super) fn select(gate: &Value, wanted: impl Fn(&Value) -> bool) -> Value {
    let options = gate["params"]["options"].as_array().unwrap();
    let option = options.iter().find(|option| wanted(option)).unwrap();
    let outcome = json!({ "outcome": "selected", "optionId": option["optionId"] });
    json!({ "jsonrpc": "2.0", "id": gate["id"], "result": { "outcome": outcome } })
}

/// A device that renders forms and takes back the drafts of its prompts.
fn forms_client(session: &Session) -> Client {
    let client = session.client();
    client.connection.negotiate(ClientOptions {
        elicitation_form: true,
        queued_prompts: true,
        ..ClientOptions::default()
    });
    client
}

/// Waits for the `$/cancel_request` that withdraws `gate`.
pub(super) async fn withdraws(client: &mut Client, gate: &Value) {
    let id = &gate["id"];
    let note = client.take(|f| method(WITHDRAWAL)(f) && &f["params"]["requestId"] == id);
    assert_eq!(note.await["params"], json!({ "requestId": id }));
}

pub(super) async fn stop_reported_failed(events: &mut Receiver<DaemonEvent>, chat: &str) {
    let failed = async {
        loop {
            if let Ok(DaemonEvent::Error { chat_id, .. }) = events.recv().await
                && chat_id.as_deref() == Some(chat)
            {
                return;
            }
        }
    };
    let waited = tokio::time::timeout(std::time::Duration::from_secs(10), failed).await;
    waited.expect("the refused Stop is reported");
}

/// A question each device sees in its own form and a prompt held from one
/// of them: a `session/cancel` from the other withdraws both on both, a late
/// answer reaches nobody, and a prompt sent after runs once the turn ends.
#[tokio::test]
async fn a_cancel_withdraws_held_prompts_and_open_questions_on_every_device() {
    let session = Session::new().await;
    let (mut owner, mut peer) = (session.client(), forms_client(&session));
    session.busy().await;
    session.send(&peer, prompt(2, &session.chat, "held")).await;
    session.wait_until_queued(1).await;
    session
        .live
        .sink(&session.chat)
        .on_permission(question("q-1"));
    let gate = owner.take(method(PERMISSION)).await;
    assert_eq!(peer.take(method(FORM)).await["id"], gate["id"]);

    session.send(&owner, cancel(&session.chat)).await;
    let reply = peer.reply(2).await;
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&reply), cancelled);
    assert_eq!(
        reply["error"]["data"]["_mainframe.dev"]["draft"]["content"],
        "held"
    );
    withdraws(&mut owner, &gate).await;
    withdraws(&mut peer, &gate).await;
    session.send(&owner, select(&gate, |_| true)).await;
    assert!(session.live.answers().is_empty());

    session.send(&peer, prompt(3, &session.chat, "later")).await;
    session.finish_turn();
    let later = peer.reply(3).await;
    assert_eq!(
        later["result"],
        answered_with(&session.inserted("later").await[0])
    );
    assert!(session.inserted("held").await.is_empty());
    assert_eq!(session.agent_got(), ["work", "later"]);
}

/// A Stop the agent refuses still withdraws the held prompts, leaves the
/// question open on both devices and does not hold the session: a retried
/// Stop withdraws the question without waiting for the turn to end.
#[tokio::test]
async fn a_refused_cancel_leaves_questions_open_and_a_retry_runs_at_once() {
    let session = Session::new().await;
    let (mut owner, mut peer) = (session.client(), forms_client(&session));
    session.busy().await;
    session.send(&peer, prompt(2, &session.chat, "held")).await;
    session.wait_until_queued(1).await;
    session
        .live
        .sink(&session.chat)
        .on_permission(question("q-1"));
    let gate = owner.take(method(PERMISSION)).await;
    peer.take(method(FORM)).await;
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);
    let mut events = session.ctx.core.broadcast.subscribe();

    session.send(&owner, cancel(&session.chat)).await;
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&peer.reply(2).await), cancelled);
    stop_reported_failed(&mut events, &session.chat).await;
    assert!(!owner.got(method(WITHDRAWAL)) && !peer.got(method(WITHDRAWAL)));

    session.live.refuse_interrupt.store(false, Ordering::SeqCst);
    let retried = Instant::now();
    session.send(&peer, cancel(&session.chat)).await;
    withdraws(&mut owner, &gate).await;
    withdraws(&mut peer, &gate).await;
    assert!(
        retried.elapsed() < TURN_END_TIMEOUT,
        "the refused Stop held the session"
    );
    assert!(session.inserted("held").await.is_empty());
    assert_eq!(session.agent_got(), ["work"]);
}

fn launch() -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_use", "id": "parent", "name": "Task",
        "input": { "prompt": "Find the stale fixture", "description": "Investigate",
            "subagent_type": "Explore" } }))
    .unwrap()
}

fn child_call() -> MessageContent {
    serde_json::from_value(json!({ "type": "tool_use", "id": "child", "name": "Read",
        "input": { "file_path": "/tmp/report" }, "parentToolUseId": "parent" }))
    .unwrap()
}

/// A sub-agent's question goes out on its child session. The child takes no
/// prompt and no cancel: the held root prompt is withdrawn by the root's
/// close alone, which withdraws the child's question before it replies.
#[tokio::test]
async fn a_child_s_question_and_the_held_prompts_go_with_the_root_s_close() {
    let session = Session::new().await;
    let mut owner = session.client();
    session.busy().await;
    let sink = session.live.sink(&session.chat);
    sink.on_message(vec![launch()], None);
    sink.on_subagent_child("parent", vec![child_call()]);
    let child = format!("{}/agent/parent", session.chat);
    session.send(&owner, prompt(2, &session.chat, "held")).await;
    session.wait_until_queued(1).await;
    sink.on_permission(request(json!({
        "requestId": "perm-1", "toolName": "Read", "toolUseId": "child",
        "input": { "file_path": "/tmp/report" }, "suggestions": [],
    })));
    let gate = owner.take(method(PERMISSION)).await;
    assert_eq!(gate["params"]["sessionId"], json!(child));

    let refused = session.send(&owner, prompt(3, &child, "hi")).await;
    assert_eq!(inline_code(refused), json!(-32602));
    session.send(&owner, cancel(&child)).await;
    session.send(&owner, close(4, &session.chat)).await;
    assert_eq!(
        withdrawn(&owner.reply(2).await),
        (json!(-32800), json!("closed"))
    );
    withdraws(&mut owner, &gate).await;
    assert!(owner.unanswered(4));
    session.finish_turn();
    assert_eq!(owner.reply(4).await["result"], json!({}));
    assert_eq!(session.agent_got(), ["work"]);
}

/// A close the agent will not stop for fails and keeps the session active
/// here with its request open and answerable; a retried close withdraws the
/// next request before its reply.
#[tokio::test]
async fn a_close_that_cannot_stop_keeps_its_request_open_and_answerable() {
    let session = Session::new().await;
    let mut owner = session.client();
    session.busy().await;
    let sink = session.live.sink(&session.chat);
    sink.on_permission(bash("perm-1"));
    let gate = owner.take(method(PERMISSION)).await;
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);

    session.send(&owner, close(3, &session.chat)).await;
    let failed = owner.reply(3).await;
    assert_eq!(
        failed["error"]["message"],
        "internal error: session could not be stopped"
    );
    assert!(
        !owner.got(method(WITHDRAWAL)),
        "a failed close withdraws nothing"
    );
    let allow = select(&gate, |option| option["kind"] == "allow_once");
    session.send(&owner, allow).await;
    let behaviors: Vec<_> = session.live.answers().iter().map(|a| a.behavior).collect();
    assert_eq!(behaviors, [ControlBehavior::Allow]);

    session.live.refuse_interrupt.store(false, Ordering::SeqCst);
    sink.on_permission(bash("perm-2"));
    let next = owner.take(method(PERMISSION)).await;
    session.send(&owner, close(4, &session.chat)).await;
    withdraws(&mut owner, &next).await;
    session.finish_turn();
    assert_eq!(owner.reply(4).await["result"], json!({}));
}

/// A delete the agent will not stop for fails and keeps the session active
/// on every device with its request open; a retry withdraws it and deletes.
#[tokio::test]
async fn a_delete_that_cannot_stop_keeps_the_request_open_on_every_device() {
    let session = Session::new().await;
    let (mut owner, mut peer) = (session.client(), session.client());
    session.busy().await;
    session
        .live
        .sink(&session.chat)
        .on_permission(bash("perm-1"));
    let gate = owner.take(method(PERMISSION)).await;
    peer.take(method(PERMISSION)).await;
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);

    session.send(&peer, delete(3, &session.chat)).await;
    let failed = peer.reply(3).await;
    assert_eq!(
        failed["error"]["message"],
        "internal error: session could not be stopped"
    );
    assert!(!owner.got(method(WITHDRAWAL)) && !peer.got(method(WITHDRAWAL)));
    let active = [&owner, &peer].map(|client| client.connection.is_active(&session.chat));
    assert_eq!(active, [true, true]);

    session.live.refuse_interrupt.store(false, Ordering::SeqCst);
    session.send(&peer, delete(4, &session.chat)).await;
    withdraws(&mut owner, &gate).await;
    withdraws(&mut peer, &gate).await;
    session.finish_turn();
    assert_eq!(peer.reply(4).await["result"], json!({}));
    assert!(session.live.answers().is_empty());
}
