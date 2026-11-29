use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::transcript_presentation::{HIDDEN_PROMPT_EVENT_KEY, TURN_GROUP_KEY};

use super::support::*;
use serde_json::{Value, json};

#[tokio::test]
async fn notification_replies_match_reloaded_history() {
    let notification = |uuid: &str, prompt: Option<&str>| {
        let mut event = json!({"type":"user","uuid":uuid,"message":{"role":"user",
            "content":format!("<task-notification><summary>{uuid} finished</summary></task-notification>")}});
        if let Some(prompt) = prompt {
            event["promptId"] = json!(prompt);
        }
        event
    };
    let resume = json!({"type":"user","uuid":"resume","promptId":"shared","isMeta":true,
        "message":{"role":"user","content":"Continue"}});
    let steer = json!({"type":"user","uuid":"steer","promptId":"steer","isReplay":true,
        "message":{"role":"user","content":"Change direction"}});
    let answer = |id| assistant(id, id, json!("tool_use"));
    assert_notification_parity(
        vec![
            resume,
            assistant("resumed", "resumed", json!("end_turn")),
            result(),
            notification("later", Some("shared")),
            answer("reply"),
        ],
        &[("resumed", None), ("reply", Some("later finished"))],
    )
    .await;
    assert_notification_parity(
        vec![
            notification("first", Some("first")),
            answer("working"),
            notification("second", Some("second")),
            answer("reply"),
        ],
        &[
            ("working", Some("first finished")),
            ("reply", Some("second finished")),
        ],
    )
    .await;
    assert_notification_parity(
        vec![
            notification("first", Some("first")),
            answer("working"),
            steer,
            answer("reply"),
        ],
        &[("working", Some("first finished")), ("reply", None)],
    )
    .await;
    assert_notification_parity(
        vec![notification("fallback", None), answer("reply")],
        &[("reply", Some("fallback finished"))],
    )
    .await;
}

async fn assert_notification_parity(events: Vec<Value>, expected: &[(&str, Option<&str>)]) {
    let session = session();
    let sink = RecordingSink::default();
    let mut parent = Value::Null;
    let mut jsonl = String::new();
    for mut event in events {
        event["session_id"] = json!("provider-session");
        feed(&session, &sink, event.clone());
        if event["type"] == "result" {
            continue;
        }
        event["sessionId"] = json!("provider-session");
        event["parentUuid"] = parent;
        event["timestamp"] = json!("2026-01-01T00:00:00Z");
        parent = event["uuid"].clone();
        jsonl.push_str(&format!("{event}\n"));
    }
    let dir = tempfile::Builder::new()
        .prefix("mf-549-")
        .tempdir()
        .unwrap();
    std::fs::write(dir.path().join("provider-session.jsonl"), jsonl).unwrap();
    let history =
        crate::history::load_history_in_dir("provider-session", &dir.path().to_string_lossy())
            .await
            .unwrap();
    assert_notification_rows(&sink, &history, expected);
}

fn assert_notification_rows(
    sink: &RecordingSink,
    history: &[ChatMessage],
    expected: &[(&str, Option<&str>)],
) {
    let row = |content: &[MessageContent], event: Option<String>, group: Option<String>| {
        let [MessageContent::Leaf(LeafContent::Text { text, .. })] = content else {
            panic!("expected one text block");
        };
        let group = event
            .as_ref()
            .map(|_| group.expect("notification prompt group"));
        (text.clone(), event, group)
    };
    let reloaded: Vec<_> = history
        .iter()
        .filter(|m| m.r#type == ChatMessageType::Assistant)
        .map(|m| {
            let meta = |key| m.metadata.as_ref()?.get(key)?.as_str().map(str::to_string);
            row(
                &m.content,
                meta(HIDDEN_PROMPT_EVENT_KEY),
                meta(TURN_GROUP_KEY),
            )
        })
        .collect();
    let live: Vec<_> = sink
        .messages
        .lock()
        .unwrap()
        .iter()
        .zip(sink.prompt_events.lock().unwrap().iter())
        .zip(sink.prompt_groups.lock().unwrap().iter())
        .map(|(((content, _, _), event), group)| row(content, event.clone(), group.clone()))
        .collect();
    assert_eq!(live, reloaded);
    assert_eq!(
        live.iter()
            .map(|(text, event, _)| (text.as_str(), event.as_deref()))
            .collect::<Vec<_>>(),
        expected
    );
}
