use mainframe_types::chat::{ChatMessage, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::transcript_presentation::PRESENTATION_CONTEXT_KEY;

use super::sessions::id;
use super::*;

fn text(text: &str) -> Vec<MessageContent> {
    vec![MessageContent::Leaf(LeafContent::Text {
        text: text.into(),
        parent_tool_use_id: None,
    })]
}

fn message(kind: &str, text: &str, state: Option<&str>) -> ChatMessage {
    let metadata = state.map(|state| json!({ PRESENTATION_CONTEXT_KEY: { "state": state } }));
    serde_json::from_value(json!({"id": text, "chatId": "native", "type": kind,
        "timestamp": "now", "content": [{"type": "text", "text": text}], "metadata": metadata}))
    .unwrap()
}

fn stopped(rows: &Value) -> Vec<(&str, bool)> {
    let rows = rows.as_array().unwrap();
    rows.iter()
        .map(|row| (row["text"].as_str().unwrap(), row["stopped"] == true))
        .collect()
}

#[tokio::test]
async fn a_reply_is_read_while_it_is_written_and_only_once_when_it_is_done() {
    let worker = Worker::start("shared-bot-writing").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let session = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    let sink = worker.live.sink(&chat);
    let second = |text: &'static str| move |data: &Value| data["rows"][1]["text"] == text;
    for written in ["Here is", "Here is a hero"] {
        sink.on_message_partial("m1", text(written));
        let read = worker.read_until("t-a", &session, second(written)).await;
        assert_eq!(
            read["rows"],
            json!([
                {"role": "user", "text": "Draft a hero", "complete": true},
                {"role": "assistant", "text": written, "complete": false},
            ])
        );
    }
    sink.on_message(text("Here is a hero."), None);
    worker.live.end_turn(&chat, "success");
    let done = worker
        .read_until("t-a", &session, |data| data["running"] == false)
        .await;
    assert_eq!(
        done["rows"],
        json!([
            {"role": "user", "text": "Draft a hero", "complete": true},
            {"role": "assistant", "text": "Here is a hero.", "complete": true},
        ])
    );
}

#[tokio::test]
async fn a_stop_marks_the_question_it_ended_for_every_reader() {
    let worker = Worker::start("shared-bot-stopped").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let session = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    let route = format!("POST /shared-bot/sessions/{session}/stop");
    let (status, _) = worker.call(Some("t-a"), &route, Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    worker.live.end_turn(&chat, "interrupted");
    let ended = |data: &Value| data["running"] == false;
    let read = worker.read_until("t-b", &session, ended).await;
    assert_eq!(stopped(&read["rows"]), [("Draft a hero", true)]);

    worker.ask("t-a", "direct", "r2", "Add a footer").await;
    worker.wait_for_sends(2).await;
    worker.live.end_turn(&chat, "success");
    let done = |data: &Value| data["running"] == false && data["rows"][1].is_object();
    let read = worker.read_until("t-b", &session, done).await;
    assert_eq!(
        stopped(&read["rows"]),
        [("Draft a hero", true), ("Add a footer", false)]
    );
}

#[tokio::test]
async fn a_restarted_worker_still_knows_which_runs_were_stopped() {
    let worker = Worker::start("shared-bot-stopped-restart").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let session = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    worker.live.end_turn(&chat, "success");
    let restarted = worker
        .restarted(vec![
            message("user", "one", None),
            message("assistant", "Half", None),
            message("user", "[Request interrupted by user]", None),
            message("user", "two", None),
            message("assistant", "Cut", Some("cancelled")),
            message("user", "three", None),
            message("assistant", "Done", Some("completed")),
        ])
        .await;
    let route = format!("GET /shared-bot/sessions/{session}");
    let (_, body) = restarted.call(Some("t-a"), &route, Value::Null).await;
    assert_eq!(
        stopped(&body["data"]["rows"]),
        [
            ("one", true),
            ("Half", false),
            ("two", true),
            ("Cut", false),
            ("three", false),
            ("Done", false)
        ]
    );
}
