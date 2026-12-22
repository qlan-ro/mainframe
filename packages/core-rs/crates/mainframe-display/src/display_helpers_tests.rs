use super::*;
use crate::message_grouping::GroupedMessage;
use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::display::DisplayContent;
use serde_json::json;

fn to_tool_call_result(block: &MessageContent) -> Option<ToolCallResult> {
    to_tool_call_result_with_decoders(block, None, None, &crate::decoders::MainframeDecoders)
}

fn content_from(v: Value) -> MessageContent {
    serde_json::from_value(v).unwrap()
}

fn categories(v: Value) -> ToolCategories {
    serde_json::from_value(v).unwrap()
}

// ── convertAssistantContent — AskUserQuestion ──────────────────────────────
fn grouped_auq(tool_use_id: &str, with_result: bool) -> GroupedMessage {
    let base = ChatMessage {
        id: "g".to_string(),
        chat_id: "c".to_string(),
        r#type: ChatMessageType::Assistant,
        content: vec![content_from(json!({
            "type": "tool_use",
            "id": tool_use_id,
            "name": "AskUserQuestion",
            "input": { "questions": [{ "question": "Which DB?" }] },
        }))],
        timestamp: "t".to_string(),
        metadata: None,
    };
    let mut tool_results = HashMap::new();
    if with_result {
        tool_results.insert(
            tool_use_id.to_string(),
            content_from(json!({
                "type": "tool_result",
                "toolUseId": tool_use_id,
                "content": "User has answered your questions: \"Which DB?\"=\"Postgres\". You can now continue with the user's answers in mind.",
                "isError": false,
            })),
        );
    }
    GroupedMessage { base, tool_results }
}

fn auq_categories() -> ToolCategories {
    categories(json!({
        "explore": [],
        "hidden": ["AskUserQuestion"],
        "progress": [],
        "subagent": [],
    }))
}

fn find_tool_call(content: &[DisplayContent]) -> Value {
    content
        .iter()
        .map(|c| serde_json::to_value(c).unwrap())
        .find(|v| v["type"] == "tool_call")
        .expect("a tool_call")
}

#[test]
fn ask_user_question_is_default_once_answered_and_hidden_while_pending() {
    let cats = auq_categories();
    let answered = find_tool_call(&convert_assistant_content(
        &grouped_auq("tu1", true),
        Some(&cats),
    ));
    assert_eq!(answered["category"], "default");
    assert_eq!(
        answered["result"]["askUserQuestion"],
        json!([{ "question": "Which DB?", "answer": ["Postgres"] }])
    );
    let pending = find_tool_call(&convert_assistant_content(
        &grouped_auq("tu2", false),
        Some(&cats),
    ));
    assert_eq!(pending["category"], "hidden");
}

// ── convertAssistantContent — #419 subagent results + hidden thinking ───────
fn grouped_from(blocks: Vec<Value>) -> GroupedMessage {
    let base = ChatMessage {
        id: "g".to_string(),
        chat_id: "c".to_string(),
        r#type: ChatMessageType::Assistant,
        content: blocks.into_iter().map(content_from).collect(),
        timestamp: "t".to_string(),
        metadata: None,
    };
    GroupedMessage {
        base,
        tool_results: HashMap::new(),
    }
}

#[test]
fn skips_empty_prose_thinking_blocks() {
    let g = grouped_from(vec![
        json!({ "type": "thinking", "thinking": "  \n " }),
        json!({ "type": "thinking", "thinking": "real reasoning" }),
    ]);
    let out = convert_assistant_content(&g, None);
    let thinkings: Vec<Value> = out
        .iter()
        .map(|c| serde_json::to_value(c).unwrap())
        .filter(|v| v["type"] == "thinking")
        .collect();
    assert_eq!(thinkings.len(), 1);
    assert_eq!(thinkings[0]["thinking"], "real reasoning");
}

#[test]
fn surfaces_in_content_tool_result_on_child_tool_call() {
    // Live shape: subagent child results are appended as tool_result blocks
    // inside the same assistant content (not standalone messages).
    let g = grouped_from(vec![
        json!({ "type": "tool_use", "id": "c1", "name": "Bash", "input": { "command": "ls" }, "parentToolUseId": "task1" }),
        json!({ "type": "tool_result", "toolUseId": "c1", "content": "child-output", "isError": false, "parentToolUseId": "task1" }),
    ]);
    let out = convert_assistant_content(&g, None);
    let call = find_tool_call(&out);
    assert_eq!(call["id"], "c1");
    assert_eq!(call["result"]["content"], "child-output");
}

// ── tool result truncation ────────────────────────────────────────────
#[test]
fn leaves_small_content_and_structured_fields_intact() {
    let block = content_from(json!({
        "type": "tool_result", "toolUseId": "id2", "content": "ok", "isError": false,
        "structuredPatch": [{ "oldStart": 1, "oldLines": 1, "newStart": 1, "newLines": 1, "lines": ["-a", "+b"] }],
    }));
    let r = to_tool_call_result(&block).unwrap();
    assert_eq!(r.truncated, None);
    assert_eq!(r.content, "ok");
    assert_eq!(
        r.structured_patch.as_ref().map(|patch| patch.len()),
        Some(1)
    );
}

#[path = "display_question_envelope_tests.rs"]
mod question_envelopes;

#[test]
fn a_quoted_response_tag_is_prose_and_a_duplicate_provider_error_is_hidden() {
    let raw: Vec<ChatMessage> = serde_json::from_value(json!([
        { "id": "u", "chatId": "c", "type": "user", "timestamp": "t",
          "content": [{ "type": "text", "text": "why <mainframe-command-response>?" }] },
        { "id": "e", "chatId": "c", "type": "error", "timestamp": "t",
          "content": [{ "type": "error", "message": "twice" }],
          "metadata": { "duplicateProviderError": true } },
    ]))
    .unwrap();
    let ids: Vec<_> = crate::display_pipeline::prepare_messages_for_client(&raw, None)
        .into_iter()
        .map(|message| message.id)
        .collect();
    assert_eq!(ids, ["u"]);
}
