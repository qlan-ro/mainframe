//! What reloaded history says a notification ended, and where its wake goes.
use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::transcript_presentation::{
    ENDED_TASKS_KEY, HIDDEN_PROMPT_EVENT_KEY, TURN_GROUP_KEY,
};
use serde_json::{Value, json};

use crate::history::load_history_in_dir;

const SESSION: &str = "s-prompt-ends";

/// Loads `records` as a transcript, each chained to the one before it.
async fn load(records: Vec<Value>) -> Vec<ChatMessage> {
    let mut parent = Value::Null;
    let mut jsonl = String::new();
    for (index, mut record) in records.into_iter().enumerate() {
        record["sessionId"] = json!(SESSION);
        record["parentUuid"] = parent.clone();
        record["timestamp"] = json!(format!("2026-01-01T00:00:{index:02}Z"));
        parent = record["uuid"].clone();
        jsonl.push_str(&format!("{record}\n"));
    }
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(format!("{SESSION}.jsonl")), jsonl).unwrap();
    load_history_in_dir(SESSION, &dir.path().to_string_lossy())
        .await
        .unwrap()
}

fn prompt(uuid: &str) -> Value {
    json!({"type":"user","uuid":uuid,"promptId":uuid,"message":{"role":"user","content":"Go"}})
}

fn reply(uuid: &str, stop: &str, content: Value) -> Value {
    json!({"type":"assistant","uuid":uuid,
        "message":{"id":uuid,"role":"assistant","stop_reason":stop,"content":content}})
}

fn said(uuid: &str, stop: &str) -> Value {
    reply(uuid, stop, json!([{"type":"text","text":uuid}]))
}

fn notified(uuid: &str, body: &str) -> Value {
    json!({"type":"user","uuid":uuid,"promptId":uuid,"message":{"role":"user",
        "content":format!("<task-notification>{body}</task-notification>")}})
}

fn background_command(uuid: &str, call: &str) -> Value {
    reply(
        uuid,
        "tool_use",
        json!([{"type":"tool_use","id":call,"name":"Bash","input":{"command":"npm run dev",
        "description":"Start the dev server","run_in_background":true}}]),
    )
}

fn launched(uuid: &str, call: &str, task: &str) -> Value {
    json!({"type":"user","uuid":uuid,"message":{"role":"user","content":[{"type":"tool_result",
        "tool_use_id":call,"content":format!("Command running in background with ID: {task}. Output is being written to: /tmp/{task}.output")}]}})
}

fn meta<'a>(messages: &'a [ChatMessage], id: &str, key: &str) -> Option<&'a Value> {
    let message = messages.iter().find(|message| message.id == id)?;
    message.metadata.as_ref()?.get(key)
}

#[tokio::test]
async fn a_notification_naming_its_call_lands_on_the_reply_it_wakes() {
    let messages = load(vec![
        prompt("p1"),
        said("a1", "end_turn"),
        notified(
            "n1",
            "<tool-use-id>toolu_bg</tool-use-id><status>completed</status><summary>Build finished</summary>",
        ),
        said("h1", "end_turn"),
    ])
    .await;
    assert_eq!(
        meta(&messages, "h1", ENDED_TASKS_KEY),
        Some(&json!([{"call":"toolu_bg","status":"completed"}]))
    );
    assert_eq!(
        meta(&messages, "h1", HIDDEN_PROMPT_EVENT_KEY),
        Some(&json!("Build finished"))
    );
    // A progress update names no end.
    let progress = json!({"message":{"content":"<task-notification><tool-use-id>t</tool-use-id><status>running</status></task-notification>"}});
    assert_eq!(super::super::ends::notified_end(&progress), None);
}

#[tokio::test]
async fn a_background_commands_notification_by_task_id_resolves_through_its_launch() {
    // The CLI's background-command notification names only the task.
    let messages = load(vec![
        prompt("p1"),
        background_command("a1", "toolu_bg"),
        launched("r1", "toolu_bg", "task-2"),
        said("a2", "end_turn"),
        notified(
            "n1",
            "\n<task-id>task-2</task-id>\n<status>failed</status>\n<summary>Exited with code 4</summary>\n",
        ),
        said("h1", "end_turn"),
    ])
    .await;
    assert_eq!(
        meta(&messages, "h1", ENDED_TASKS_KEY),
        Some(
            &json!([{"call":"toolu_bg","status":"failed","kind":"command",
            "label":"Start the dev server"}])
        )
    );
}

#[tokio::test]
async fn a_notification_inside_a_running_turn_ends_work_without_opening_a_turn() {
    let messages = load(vec![
        prompt("p1"),
        background_command("a1", "toolu_bg"),
        launched("r1", "toolu_bg", "task-2"),
        notified(
            "n1",
            "<task-id>task-2</task-id><status>completed</status><summary>Server ready</summary>",
        ),
        said("a2", "end_turn"),
        said("f1", "end_turn"),
    ])
    .await;
    let group = |id| meta(&messages, id, TURN_GROUP_KEY);
    // The turn goes on through it: no new group, no event.
    assert_eq!(group("a2"), group("a1"));
    assert_eq!(meta(&messages, "a2", HIDDEN_PROMPT_EVENT_KEY), None);
    let ended = json!([{"call":"toolu_bg","status":"completed","kind":"command",
        "label":"Start the dev server"}]);
    assert_eq!(meta(&messages, "a2", ENDED_TASKS_KEY), Some(&ended));
    // The turn after it is the one it woke.
    assert_ne!(group("f1"), group("a1"));
    assert_eq!(
        meta(&messages, "f1", HIDDEN_PROMPT_EVENT_KEY),
        Some(&json!("Server ready"))
    );
    assert_eq!(meta(&messages, "f1", ENDED_TASKS_KEY), Some(&ended));
    let replies = messages
        .iter()
        .filter(|message| message.r#type == ChatMessageType::Assistant)
        .count();
    assert_eq!(replies, 3);
}

#[tokio::test]
async fn a_notification_the_running_turn_took_in_ends_work_and_wakes_nothing() {
    let taken_in = json!({"type":"attachment","uuid":"n1","attachment":{"type":"queued_command",
        "commandMode":"task-notification","prompt":"<task-notification><task-id>task-2</task-id><status>completed</status><summary>Server ready</summary></task-notification>"}});
    let messages = load(vec![
        prompt("p1"),
        background_command("a1", "toolu_bg"),
        launched("r1", "toolu_bg", "task-2"),
        taken_in,
        said("a2", "end_turn"),
        said("f1", "end_turn"),
    ])
    .await;
    let ended = json!([{"call":"toolu_bg","status":"completed","kind":"command",
        "label":"Start the dev server"}]);
    assert_eq!(meta(&messages, "a2", ENDED_TASKS_KEY), Some(&ended));
    // It is over with the turn that took it in.
    assert_eq!(meta(&messages, "f1", ENDED_TASKS_KEY), None);
    for id in ["a2", "f1"] {
        assert_eq!(meta(&messages, id, HIDDEN_PROMPT_EVENT_KEY), None, "{id}");
    }
}
