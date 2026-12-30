//! Finds the tool call that the history of a chat without a live session leaves open.
use std::collections::HashSet;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;

pub(crate) type ToolCall<'a> = (
    &'a str,
    &'a str,
    &'a std::collections::HashMap<String, serde_json::Value>,
);

/// The newest top-level tool call of the last turn that no result answered,
/// unless it is a question. A prompt still waiting in the queue is not a turn.
pub(crate) fn unanswered_tool_call(messages: &[ChatMessage]) -> Option<ToolCall<'_>> {
    let mut answered_tool_use_ids: HashSet<&str> = HashSet::new();
    for msg in messages.iter().rev().filter(|msg| !is_queued(msg)) {
        if ends_permission_search(msg) {
            return None;
        }
        for block in &msg.content {
            match block {
                MessageContent::Node(MessageContentNode::ToolResult {
                    tool_use_id,
                    content,
                    is_error,
                    ..
                }) => {
                    let is_permission_failure =
                        *is_error && content.contains("permission request failed");
                    if !is_permission_failure {
                        answered_tool_use_ids.insert(tool_use_id);
                    }
                }
                MessageContent::Node(MessageContentNode::ToolUse {
                    id,
                    name,
                    input,
                    parent_tool_use_id: None,
                    ..
                }) => {
                    let open =
                        name != "AskUserQuestion" && !answered_tool_use_ids.contains(id.as_str());
                    return open.then_some((name.as_str(), id.as_str(), input));
                }
                _ => {}
            }
        }
    }
    None
}

fn ends_permission_search(msg: &ChatMessage) -> bool {
    let has_user_text = msg.r#type == ChatMessageType::User
        && msg
            .content
            .iter()
            .any(|b| matches!(b, MessageContent::Leaf(LeafContent::Text { .. })));

    if has_user_text {
        return true;
    }

    if msg.r#type == ChatMessageType::Assistant
        && !msg
            .content
            .iter()
            .any(|b| matches!(b, MessageContent::Node(MessageContentNode::ToolUse { .. })))
    {
        return true;
    }

    false
}

fn is_queued(msg: &ChatMessage) -> bool {
    let metadata = msg.metadata.as_ref();
    metadata.and_then(|metadata| metadata.get("queued")?.as_bool()) == Some(true)
}
