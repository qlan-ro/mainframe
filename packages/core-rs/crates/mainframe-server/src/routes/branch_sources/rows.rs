//! A conversation as the text rows another person or worker may read: what the
//! chat shows, with hidden instructions, tool inputs and reasoning left out.

use mainframe_types::{
    chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode},
    content::LeafContent,
    private_fork::ForkRole,
    transcript_presentation::PRESENTATION_CONTEXT_KEY,
};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize)]
pub(crate) struct Row {
    pub(super) id: String,
    pub(crate) role: ForkRole,
    pub(crate) text: String,
    pub(crate) complete: bool,
}

pub(crate) struct Projection {
    pub(crate) rows: Vec<Row>,
    /// The last turn was cancelled or failed.
    pub(crate) stopped: bool,
}

fn visible(message: &ChatMessage) -> bool {
    !message.metadata.as_ref().is_some_and(|meta| {
        ["queued", "provisional", "hidden", "isMeta"]
            .iter()
            .any(|key| meta.get(*key).and_then(|v| v.as_bool()) == Some(true))
    })
}

fn stopped(message: &ChatMessage) -> bool {
    let failed_state = message
        .metadata
        .as_ref()
        .and_then(|meta| meta.get(PRESENTATION_CONTEXT_KEY))
        .filter(|context| context.get("parentToolUseId").is_none())
        .and_then(|context| context.get("state")?.as_str())
        .is_some_and(|state| matches!(state, "cancelled" | "failed"));
    failed_state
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
    for m in messages {
        started |= m.r#type == ChatMessageType::User && visible(m);
        if !started {
            continue;
        }
        failed |= stopped(m);
        if !visible(m) {
            continue;
        }
        for item in &m.content {
            if let Some((role, text)) = part(m.r#type, item, &results)
                && !text.trim().is_empty()
            {
                if role == ForkRole::User {
                    (turn, failed) = (rows.len(), false);
                }
                rows.push(Row {
                    id: rows.len().to_string(),
                    role,
                    text,
                    complete: true,
                });
            }
        }
    }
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

fn outputs(messages: &[ChatMessage]) -> HashMap<&str, &str> {
    messages
        .iter()
        .filter(|m| visible(m))
        .flat_map(|m| &m.content)
        .filter_map(|part| match part {
            MessageContent::Node(MessageContentNode::ToolResult {
                parent_tool_use_id: None,
                tool_use_id,
                content,
                ..
            }) => Some((tool_use_id.as_str(), content.as_str())),
            _ => None,
        })
        .collect()
}

fn part(
    kind: ChatMessageType,
    item: &MessageContent,
    results: &HashMap<&str, &str>,
) -> Option<(ForkRole, String)> {
    match (kind, item) {
        (
            ChatMessageType::User | ChatMessageType::Assistant,
            MessageContent::Leaf(LeafContent::Text {
                text,
                parent_tool_use_id: None,
            }),
        ) => {
            let role = if kind == ChatMessageType::User {
                ForkRole::User
            } else {
                ForkRole::Assistant
            };
            Some((role, text.clone()))
        }
        (
            ChatMessageType::Assistant | ChatMessageType::ToolUse,
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                name,
                parent_tool_use_id: None,
                ..
            }),
        ) => {
            let text = match results.get(id.as_str()) {
                Some(out) if !out.is_empty() => format!("{name}\n{out}"),
                _ => name.clone(),
            };
            Some((ForkRole::Tool, text))
        }
        _ => None,
    }
}
