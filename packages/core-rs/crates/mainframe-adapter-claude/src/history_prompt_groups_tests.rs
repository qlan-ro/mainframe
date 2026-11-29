use std::collections::HashMap;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;

use super::PromptGroups;
use crate::history::load_history_in_dir;

const SESSION: &str = "s-prompt-groups";
const LIMIT: &str = "You've hit your session limit · resets 4:20pm (Europe/Bucharest)";

async fn load_fixture() -> Vec<ChatMessage> {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join(format!("{SESSION}.jsonl")),
        include_str!("__fixtures__/hidden-prompt-groups.jsonl"),
    )
    .unwrap();
    load_history_in_dir(SESSION, &dir.path().to_string_lossy())
        .await
        .unwrap()
}

fn turn_group(message: &ChatMessage) -> Option<&str> {
    message.metadata.as_ref()?.get(TURN_GROUP_KEY)?.as_str()
}

fn first_text(message: &ChatMessage) -> Option<&str> {
    message.content.iter().find_map(|block| match block {
        MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
        _ => None,
    })
}

/// Turn group of every assistant message, keyed by its first text block.
fn groups_by_text(messages: &[ChatMessage]) -> HashMap<String, Option<String>> {
    messages
        .iter()
        .filter(|m| m.r#type == ChatMessageType::Assistant)
        .filter_map(|m| {
            Some((
                first_text(m)?.to_string(),
                turn_group(m).map(str::to_string),
            ))
        })
        .collect()
}

/// The group key of a group whose first reply has API id `first`.
fn key(first: &str) -> Option<String> {
    Some(format!("[\"{SESSION}\",\"{first}\"]"))
}

#[tokio::test]
async fn each_hidden_task_notification_reply_gets_its_own_prompt_group() {
    let messages = load_fixture().await;
    let limits: Vec<_> = messages
        .iter()
        .filter(|m| first_text(m) == Some(LIMIT))
        .map(turn_group)
        .collect();
    assert_eq!(
        limits,
        ["msg_lim1", "msg_lim2", "msg_lim3", "msg_lim4", "msg_lim5"]
            .map(key)
            .iter()
            .map(Option::as_deref)
            .collect::<Vec<_>>()
    );
}

#[tokio::test]
async fn one_prompt_keeps_thinking_text_tool_rows_and_tool_results_together() {
    let messages = load_fixture().await;
    let assistant_groups: Vec<_> = messages
        .iter()
        .filter(|m| m.r#type == ChatMessageType::Assistant)
        .take(4)
        .map(turn_group)
        .collect();
    assert_eq!(assistant_groups, vec![key("msg_1").as_deref(); 4]);
    let results: Vec<_> = messages
        .iter()
        .filter(|m| m.r#type == ChatMessageType::ToolResult)
        .collect();
    assert_eq!(results.len(), 2);
    assert!(results.iter().all(|m| turn_group(m).is_none()));
}

/// A group closes where the live stream's `result` would: at a reply that
/// ends its turn. Each provider turn after it is a group of its own, keyed by
/// its first reply, whatever prompt record (hidden, `isMeta`) led to it.
#[tokio::test]
async fn a_reply_that_ends_its_turn_closes_the_group() {
    let groups = groups_by_text(&load_fixture().await);
    assert_eq!(groups["Launching both checks."], key("msg_1"));
    assert_eq!(groups["Both checks finished."], key("msg_1"));
    assert_eq!(groups["No response requested."], key("msg_nr"));
    assert_eq!(groups["Progress: the build passed."], key("msg_p1"));
    assert_eq!(groups["Progress: the tests passed."], key("msg_p2"));
    assert_eq!(
        groups["Invalid API key · Please run /login"],
        key("msg_auth")
    );
    assert_eq!(groups["Updating the docs."], key("msg_q1"));
    // No API id: the record's own uuid keys it, as the live sink's id does.
    assert_eq!(groups["Reply without an API id."], key("noapi"));
}

/// Groups follow file order, as the live stream does: ancestry no longer
/// decides them, so a reply with a broken chain still gets its own group.
/// Sidechain replies are never part of the main transcript's groups.
#[tokio::test]
async fn groups_follow_file_order_not_ancestry() {
    let groups = groups_by_text(&load_fixture().await);
    assert_eq!(groups["Reply with a missing parent."], key("msg_orphan"));
    assert_eq!(groups["Cycle one."], key("msg_c1"));
    assert_eq!(groups["Cycle two."], key("msg_c2"));
    assert_eq!(groups["After compaction."], key("msg_postc"));
    assert!(!groups.contains_key("Sidechain reply."));
}

#[test]
fn a_duplicate_uuid_keeps_its_first_group() {
    let mut groups = PromptGroups::default();
    let reply = |api: &str| {
        serde_json::json!({"type":"assistant","uuid":"a","sessionId":"s",
            "message":{"id":api,"stop_reason":"end_turn"}})
    };
    groups.observe(&reply("first"), "fallback");
    groups.observe(&reply("second"), "fallback");
    groups.track(0, &reply("first"));
    let mut messages = vec![ChatMessage {
        id: "a".into(),
        chat_id: "c".into(),
        r#type: ChatMessageType::Assistant,
        content: Vec::new(),
        timestamp: "t".into(),
        metadata: None,
    }];
    groups.apply(&mut messages);
    assert_eq!(turn_group(&messages[0]), Some("[\"s\",\"first\"]"));
}

#[tokio::test]
async fn task_event_follows_the_prompt_ancestry_without_labeling_meta_resumes() {
    use mainframe_types::transcript_presentation::HIDDEN_PROMPT_EVENT_KEY;
    let messages = load_fixture().await;
    let event = |answer| {
        messages
            .iter()
            .find(|m| first_text(m) == Some(answer))
            .and_then(|message| {
                message
                    .metadata
                    .as_ref()?
                    .get(HIDDEN_PROMPT_EVENT_KEY)?
                    .as_str()
            })
    };
    assert_eq!(event(LIMIT), Some("Background task finished"));
    assert_eq!(event("No response requested."), None);
    assert_eq!(event("Both checks finished."), None);
}

#[test]
fn notification_uses_native_summary() {
    let event = serde_json::json!({
        "origin": {"kind": "task-notification"},
        "message": {"content": [{"type":"text", "text":"<task-notification><status>failed</status><summary>Checks failed</summary></task-notification>"}]}
    });
    assert_eq!(
        super::notification_summary(&event).as_deref(),
        Some("Checks failed")
    );
}
