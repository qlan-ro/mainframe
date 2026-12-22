//! Compaction and notices as a plain ACP client sees them: one
//! `compaction_update` entity from its start to its end, the running one
//! restated to a client that resumes, and notices only while they happen.

use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_types::acp::update::{Notice, NoticeSeverity};
use serde_json::{Value, json};

use crate::gate_support::{Turn, initialize, quiet, running};
use crate::support::WsClient;
use crate::support::facade::{interrupted, read_until};

fn text(text: &str) -> mainframe_types::chat::MessageContent {
    serde_json::from_value(json!({ "type": "text", "text": text })).unwrap()
}

fn updates<'a>(frames: &'a [Value], kind: &'a str) -> impl Iterator<Item = &'a Value> {
    let updates = frames.iter().map(|frame| &frame["params"]["update"]);
    updates.filter(move |update| update["sessionUpdate"] == kind)
}

/// Each `compaction_update` as its ID, status and creation marker.
fn compactions(frames: &[Value]) -> Vec<Value> {
    let frames = updates(frames, "compaction_update");
    frames
        .map(|update| {
            json!({ "id": update["compactionId"], "status": update["status"],
                "created": update["_meta"]["_mainframe.dev"]["created"] })
        })
        .collect()
}

fn finished() -> mainframe_types::adapter::SessionResult {
    let result = json!({ "subtype": "success", "total_cost_usd": 0.0,
        "usage": { "input_tokens": 1, "output_tokens": 1 } });
    serde_json::from_value(result).unwrap()
}

/// A plain client resuming the turn's session, from the start or state only.
async fn resume(turn: &Turn, replay: bool) -> (WsClient, Vec<Value>) {
    let mut late = initialize(&turn.facade, json!({})).await;
    let mut params = json!({ "sessionId": turn.facade.chat_id, "cwd": turn.facade.cwd() });
    if replay {
        params["replayFrom"] = json!({ "type": "start" });
    }
    late.send_json(
        &json!({ "jsonrpc": "2.0", "id": 9, "method": "session/resume", "params": params }),
    )
    .await;
    let mut frames = Vec::new();
    read_until(&mut late, |frame| {
        frames.push(frame.clone());
        frame["id"] == 9
    })
    .await;
    frames.extend(quiet(&mut late).await);
    (late, frames)
}

/// The compactions a full replay and then a state-only resume receive.
async fn resumed(turn: &Turn) -> (Vec<Value>, Vec<Value>) {
    let full = compactions(&resume(turn, true).await.1);
    (full, compactions(&resume(turn, false).await.1))
}

/// The turn, its sink and the ID of the compaction it started.
async fn compacting() -> (Turn, Arc<dyn SessionSink>, Value) {
    let mut turn = running(json!({})).await;
    quiet(&mut turn.peer).await;
    let sink = turn.adapter.sink();
    sink.on_compact_start();
    sink.on_compact_start();
    let started = compactions(&quiet(&mut turn.peer).await);
    let [running] = &started[..] else {
        panic!("one in-progress frame: {started:?}")
    };
    assert_eq!(running["status"], "in_progress");
    assert_eq!(running["created"], true);
    assert!(
        running["id"].as_str().unwrap().starts_with("cmp_"),
        "{running}"
    );
    let id = running["id"].clone();
    (turn, sink, id)
}

#[tokio::test]
async fn a_compaction_is_one_entity_from_its_start_to_its_boundary() {
    let (mut turn, sink, id) = compacting().await;
    sink.on_compact(Some("boundary-uuid"));
    let done = quiet(&mut turn.peer).await;
    let completed = json!({ "id": id, "status": "completed", "created": true });
    assert_eq!(compactions(&done), std::slice::from_ref(&completed));
    assert_eq!(updates(&done, "agent_message").count(), 0, "{done:?}");
    assert_eq!(resumed(&turn).await, (vec![completed], vec![]));
    sink.on_message(vec![text("Picking up after the compaction.")], None);
    let after = quiet(&mut turn.peer).await;
    assert_eq!(updates(&after, "agent_message").count(), 1, "{after:?}");
    assert_eq!(compactions(&after), Vec::<Value>::new());
}

#[tokio::test]
async fn a_compaction_ended_without_a_boundary_reports_its_end_once_and_is_not_replayed() {
    type End = fn(&dyn SessionSink);
    let cases: [(&str, End, &str); 3] = [
        (
            "cleared without a boundary",
            |sink| sink.on_compact_reset(),
            "failed",
        ),
        ("turn ended", |sink| sink.on_result(finished()), "failed"),
        (
            "turn interrupted",
            |sink| sink.on_result(interrupted()),
            "cancelled",
        ),
    ];
    for (case, end, status) in cases {
        let (mut turn, sink, id) = compacting().await;
        end(sink.as_ref());
        sink.on_compact_reset();
        let ended = quiet(&mut turn.peer).await;
        let expected = json!({ "id": id, "status": status, "created": true });
        assert_eq!(compactions(&ended), [expected], "{case}");
        assert_eq!(resumed(&turn).await, (vec![], vec![]), "{case}");
    }
}

#[tokio::test]
async fn a_client_resuming_during_a_compaction_sees_it_running_then_completed() {
    for replay in [true, false] {
        let (turn, sink, id) = compacting().await;
        let (mut late, frames) = resume(&turn, replay).await;
        let reply = frames.iter().position(|frame| frame["id"] == 9).unwrap();
        let running = json!({ "id": id, "status": "in_progress", "created": true });
        assert_eq!(compactions(&frames[reply..]), [running], "replay: {replay}");
        sink.on_compact(Some("boundary-uuid"));
        let completed = json!({ "id": id, "status": "completed", "created": true });
        assert_eq!(
            compactions(&quiet(&mut late).await),
            [completed],
            "replay: {replay}"
        );
    }
}

#[tokio::test]
async fn a_notice_reaches_attached_clients_only_while_it_happens() {
    let mut turn = running(json!({})).await;
    quiet(&mut turn.peer).await;
    let title = "Claude found two config files and is using only one of them.";
    let sink = turn.adapter.sink();
    sink.on_notice(Notice::new(NoticeSeverity::Warning, title));
    let live = quiet(&mut turn.peer).await;
    let notices: Vec<_> = updates(&live, "notice").collect();
    let expected = json!({ "sessionUpdate": "notice", "severity": "warning", "title": title });
    assert_eq!(notices, [&expected]);
    for replay in [true, false] {
        let (_, frames) = resume(&turn, replay).await;
        assert_eq!(updates(&frames, "notice").count(), 0, "replay: {replay}");
    }
}
