use mainframe_display::message_grouping::group_messages;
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
            assistant("working", "working", json!("end_turn")),
            result(),
            notification("second", Some("first")),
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

#[tokio::test]
async fn uuid_less_notification_keeps_its_divider_live_and_on_reload() {
    let previous_prompt = json!({"type":"user","uuid":"prior","promptId":"prior","isMeta":true,
        "message":{"role":"user","content":"Continue"}});
    let notification = json!({"type":"user","promptId":"task-prompt","message":{"role":"user",
        "content":"<task-notification><summary>Checks finished</summary></task-notification>"}});
    assert_notification_parity(
        vec![
            previous_prompt,
            assistant("previous", "previous", json!("end_turn")),
            result(),
            notification,
            assistant("reply", "reply", json!("end_turn")),
        ],
        &[("previous", None), ("reply", Some("Checks finished"))],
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
        event["parentUuid"] = parent.clone();
        event["timestamp"] = json!("2026-01-01T00:00:00Z");
        if event["uuid"].is_string() {
            parent = event["uuid"].clone();
        }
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
    let rows = |messages| {
        group_messages(messages)
            .into_iter()
            .map(|message| message.base)
            .filter(|message| message.r#type == ChatMessageType::Assistant)
            .map(|message| {
                let [MessageContent::Leaf(LeafContent::Text { text, .. })] =
                    message.content.as_slice()
                else {
                    panic!(
                        "expected one reply per display group: {:?}",
                        message.content
                    );
                };
                let meta = |key| {
                    message
                        .metadata
                        .as_ref()?
                        .get(key)?
                        .as_str()
                        .map(str::to_string)
                };
                (
                    text.clone(),
                    meta(HIDDEN_PROMPT_EVENT_KEY),
                    meta(TURN_GROUP_KEY),
                )
            })
            .collect::<Vec<_>>()
    };
    let reloaded = rows(history.to_vec());
    assert_eq!(
        reloaded
            .iter()
            .map(|(text, event, _)| (text.as_str(), event.as_deref()))
            .collect::<Vec<_>>(),
        expected
    );
    let messages = sink.messages.lock().unwrap();
    let events = sink.prompt_events.lock().unwrap();
    let groups = sink.prompt_groups.lock().unwrap();
    let mut replies = messages.iter().zip(events.iter()).zip(groups.iter());
    let live = history
        .iter()
        .filter_map(|message| match message.r#type {
            // The frontend already has the submitted user message when Claude echoes it.
            ChatMessageType::User => Some(message.clone()),
            ChatMessageType::Assistant => {
                let (((content, id, presentation), event), group) = replies.next()?;
                let mut metadata = std::collections::HashMap::from([(
                    mainframe_types::transcript_presentation::PRESENTATION_CONTEXT_KEY.into(),
                    json!(presentation),
                )]);
                for (key, value) in [(HIDDEN_PROMPT_EVENT_KEY, event), (TURN_GROUP_KEY, group)] {
                    if let Some(value) = value {
                        metadata.insert(key.into(), json!(value));
                    }
                }
                Some(ChatMessage {
                    id: id.clone(),
                    content: content.clone(),
                    metadata: Some(metadata),
                    ..message.clone()
                })
            }
            _ => None,
        })
        .collect();
    assert!(replies.next().is_none());
    assert_eq!(rows(live), reloaded);
}
