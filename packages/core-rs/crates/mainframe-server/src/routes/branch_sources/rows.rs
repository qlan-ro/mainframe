//! A conversation as the text rows another person or worker may read: what the
//! chat shows, with hidden instructions, tool inputs and reasoning left out.

use mainframe_display::{names_attached_file, shown_prompt};
use mainframe_types::{
    chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode},
    content::{LeafContent, prompt_text},
    display::has_attachment_evidence,
    private_fork::{ForkRole, IMPORTED_STEP_TOOL},
    transcript_presentation::PRESENTATION_CONTEXT_KEY,
};
use serde::Serialize;
use std::collections::HashMap;

/// The words of a prompt that was only images or files, which rows can't carry.
pub(super) const LOST_ATTACHMENT: &str = "[Attachment unavailable]";

#[derive(Serialize)]
pub(crate) struct Row {
    pub(super) id: String,
    pub(crate) role: ForkRole,
    pub(crate) text: String,
    pub(crate) complete: bool,
    /// On a tool row: its result was an error, unless a stop cut the call off.
    #[serde(skip_serializing_if = "Option::is_none")]
    failed: Option<bool>,
    /// The message it came from, by position. Viewers don't get it.
    #[serde(skip)]
    pub(crate) message: usize,
    /// False for a reply that was stopped or failed. The provider may not keep it.
    #[serde(skip)]
    pub(super) settled: bool,
}

pub(crate) struct Projection {
    pub(crate) rows: Vec<Row>,
    /// The last turn was cancelled or failed.
    pub(crate) stopped: bool,
}

/// Whether the transcript shows `message`.
pub(crate) fn visible(message: &ChatMessage) -> bool {
    !message.metadata.as_ref().is_some_and(|meta| {
        ["queued", "provisional", "hidden", "isMeta"]
            .iter()
            .any(|key| meta.get(*key).and_then(|v| v.as_bool()) == Some(true))
    })
}

/// How the turn of `message` ended, where its provider says.
pub(crate) fn turn_state(message: &ChatMessage) -> Option<&str> {
    message
        .metadata
        .as_ref()
        .and_then(|meta| meta.get(PRESENTATION_CONTEXT_KEY))
        .filter(|context| context.get("parentToolUseId").is_none())
        .and_then(|context| context.get("state")?.as_str())
}

fn stopped(message: &ChatMessage) -> bool {
    turn_state(message).is_some_and(|state| matches!(state, "cancelled" | "failed"))
        || message.content.iter().any(|part| {
            matches!(
                part,
                MessageContent::Node(MessageContentNode::Error {
                    parent_tool_use_id: None,
                    ..
                })
            )
        })
}

pub(crate) fn project_rows(messages: &[ChatMessage], running: bool) -> Projection {
    let results = outputs(messages);
    let mut rows = Vec::new();
    let (mut started, mut turn, mut failed) = (false, 0, false);
    for (message, m) in messages.iter().enumerate() {
        started |= m.r#type == ChatMessageType::User && visible(m);
        if !started {
            continue;
        }
        failed |= stopped(m);
        if !visible(m) {
            continue;
        }
        for (role, text, step_failed) in parts(m, &results) {
            if text.trim().is_empty() {
                continue;
            }
            if role == ForkRole::User {
                settle(&mut rows[turn..], failed);
                (turn, failed) = (rows.len(), false);
            }
            rows.push(Row {
                id: rows.len().to_string(),
                role,
                text,
                complete: true,
                failed: step_failed,
                message,
                settled: turn_state(m).is_none_or(|state| state == "completed"),
            });
        }
    }
    settle(&mut rows[turn..], failed);
    let last = &mut rows[turn..];
    if running || failed || !last.iter().any(|r| r.role == ForkRole::Assistant) {
        for row in last {
            row.complete = false;
        }
    }
    Projection {
        rows,
        stopped: failed,
    }
}

fn settle(turn: &mut [Row], failed: bool) {
    for row in turn {
        row.settled &= !failed;
    }
}

struct Output<'a> {
    text: &'a str,
    is_error: bool,
    interrupted: bool,
}

fn outputs(messages: &[ChatMessage]) -> HashMap<&str, Output<'_>> {
    messages
        .iter()
        .filter(|m| visible(m))
        .flat_map(|m| &m.content)
        .filter_map(|part| match part {
            MessageContent::Node(MessageContentNode::ToolResult {
                parent_tool_use_id: None,
                tool_use_id,
                content,
                is_error,
                interrupted,
                ..
            }) => Some((
                tool_use_id.as_str(),
                Output {
                    text: content,
                    is_error: *is_error,
                    interrupted: *interrupted,
                },
            )),
            _ => None,
        })
        .collect()
}

/// A row's role and text, and for a tool whether it failed.
type Part = (ForkRole, String, Option<bool>);

/// What `message` shows. A prompt is one row, in the words the transcript shows.
fn parts(message: &ChatMessage, results: &HashMap<&str, Output<'_>>) -> Vec<Part> {
    if message.r#type == ChatMessageType::User {
        let typed: Vec<LeafContent> = message.content.iter().filter_map(typed).collect();
        let text = prompt_text(&typed);
        return shown_prompt(&text)
            .or_else(|| attached(message, &text).then(|| LOST_ATTACHMENT.to_owned()))
            .map(|text| (ForkRole::User, text, None))
            .into_iter()
            .collect();
    }
    let replies = message.content.iter();
    replies
        .filter_map(|item| part(message, item, results))
        .collect()
}

fn attached(message: &ChatMessage, text: &str) -> bool {
    has_attachment_evidence(message.metadata.as_ref())
        || names_attached_file(text)
        || message.content.iter().any(|item| {
            matches!(
                item,
                MessageContent::Leaf(LeafContent::Image {
                    parent_tool_use_id: None,
                    ..
                })
            )
        })
}

fn typed(item: &MessageContent) -> Option<LeafContent> {
    match item {
        MessageContent::Leaf(
            leaf @ (LeafContent::Text {
                parent_tool_use_id: None,
                ..
            }
            | LeafContent::ResourceLink {
                parent_tool_use_id: None,
                ..
            }),
        ) => Some(leaf.clone()),
        _ => None,
    }
}

fn part(
    message: &ChatMessage,
    item: &MessageContent,
    results: &HashMap<&str, Output<'_>>,
) -> Option<Part> {
    match (message.r#type, item) {
        (
            ChatMessageType::Assistant,
            MessageContent::Leaf(LeafContent::Text {
                text,
                parent_tool_use_id: None,
            }),
        ) => Some((ForkRole::Assistant, text.clone(), None)),
        (
            ChatMessageType::Assistant | ChatMessageType::ToolUse,
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                name,
                input,
                parent_tool_use_id: None,
                ..
            }),
        ) => {
            let copied = (name == IMPORTED_STEP_TOOL).then(|| input.get("tool")?.as_str());
            let name = copied.flatten().unwrap_or(name);
            let result = results.get(id.as_str());
            let text = match result {
                Some(out) if !out.text.is_empty() => format!("{name}\n{}", out.text),
                _ => name.to_owned(),
            };
            let failed = result.is_some_and(|out| {
                let stopped = out.interrupted && turn_state(message) == Some("cancelled");
                out.is_error && !stopped
            });
            Some((ForkRole::Tool, text, Some(failed)))
        }
        _ => None,
    }
}
