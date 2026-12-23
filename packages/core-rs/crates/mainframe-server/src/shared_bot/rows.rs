//! A shared bot's transcript as the rows its readers get.

use std::collections::HashSet;

use mainframe_types::acp::extensions::TurnEnd;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;
use mainframe_types::private_fork::ForkRole;
use serde::Serialize;

use crate::routes::branch_sources::turn_state;

#[derive(Debug, PartialEq, Eq, Serialize)]
pub(super) struct Row {
    role: ForkRole,
    text: String,
    complete: bool,
    /// On a question: somebody stopped the run that answered it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    stopped: bool,
}

fn text_of(content: &[MessageContent]) -> String {
    content
        .iter()
        .filter_map(|item| match item {
            MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.trim()),
            _ => None,
        })
        .filter(|text| !text.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn finished_tools(messages: &[ChatMessage]) -> HashSet<&str> {
    messages
        .iter()
        .flat_map(|message| &message.content)
        .filter_map(|item| match item {
            MessageContent::Node(MessageContentNode::ToolResult { tool_use_id, .. }) => {
                Some(tool_use_id.as_str())
            }
            _ => None,
        })
        .collect()
}

/// Claude records a stop as a prompt of its own.
fn is_stop(message: &ChatMessage) -> bool {
    message.r#type == ChatMessageType::User
        && text_of(&message.content).starts_with("[Request interrupted")
}

/// The transcript as user, assistant and tool rows. While a turn runs, its
/// replies are incomplete and so is each tool still waiting for a result.
/// `ends` says how the recent runs ended, for a provider that doesn't.
pub(super) fn rows(
    messages: &[ChatMessage],
    running: bool,
    ends: &[(String, TurnEnd)],
) -> Vec<Row> {
    let finished = finished_tools(messages);
    let current = messages
        .iter()
        .rposition(|message| message.r#type == ChatMessageType::User)
        .unwrap_or(0);
    let mut rows = Vec::new();
    let mut question = None;
    for (index, message) in messages.iter().enumerate() {
        if is_stop(message) || turn_state(message) == Some("cancelled") {
            mark_stopped(&mut rows, question);
        }
        if is_stop(message) {
            continue;
        }
        let first = rows.len();
        push_message(&mut rows, message, !running || index < current, &finished);
        if message.r#type == ChatMessageType::User && rows.len() > first {
            question = Some(first);
            rows[first].stopped = was_stopped(ends, &message.id);
        }
    }
    if let Some(row) = question.filter(|_| running) {
        rows[row].stopped = false;
    }
    rows
}

fn mark_stopped(rows: &mut [Row], question: Option<usize>) {
    if let Some(row) = question {
        rows[row].stopped = true;
    }
}

fn was_stopped(ends: &[(String, TurnEnd)], message_id: &str) -> bool {
    let of_turn = |(turn, _): &&(String, TurnEnd)| turn.strip_prefix("turn:") == Some(message_id);
    matches!(ends.iter().rev().find(of_turn), Some((_, TurnEnd::Stopped)))
}

fn push_message(
    rows: &mut Vec<Row>,
    message: &ChatMessage,
    settled: bool,
    finished: &HashSet<&str>,
) {
    match message.r#type {
        ChatMessageType::User => push_text(rows, ForkRole::User, &message.content, true),
        ChatMessageType::Assistant | ChatMessageType::ToolUse => {
            for item in &message.content {
                match item {
                    MessageContent::Node(MessageContentNode::ToolUse { id, name, .. }) => {
                        rows.push(Row {
                            role: ForkRole::Tool,
                            text: name.clone(),
                            complete: settled || finished.contains(id.as_str()),
                            stopped: false,
                        });
                    }
                    MessageContent::Leaf(_) => {
                        let text = std::slice::from_ref(item);
                        push_text(rows, ForkRole::Assistant, text, settled);
                    }
                    MessageContent::Node(_) => {}
                }
            }
        }
        _ => {}
    }
}

fn push_text(rows: &mut Vec<Row>, role: ForkRole, content: &[MessageContent], complete: bool) {
    let text = text_of(content);
    if !text.is_empty() {
        rows.push(Row {
            role,
            text,
            complete,
            stopped: false,
        });
    }
}
