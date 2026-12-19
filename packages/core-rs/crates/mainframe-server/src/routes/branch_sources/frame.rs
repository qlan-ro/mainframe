use crate::{ctx::AppCtx, respond::ApiError};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_db::branch_sources::Source;
use mainframe_types::{
    chat::{Chat, ChatMessage, ChatMessageType, ChatStatus, MessageContent, MessageContentNode},
    content::LeafContent,
    private_fork::{ForkRole, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS},
    transcript_presentation::PRESENTATION_CONTEXT_KEY,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

#[derive(Serialize)]
struct Row {
    id: String,
    role: ForkRole,
    text: String,
    complete: bool,
}

#[derive(Serialize)]
pub(super) struct Frame {
    pub title: String,
    rows: Vec<Row>,
    pub revision: String,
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

fn project_rows(messages: &[ChatMessage], running: bool) -> Vec<Row> {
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
    rows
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

fn encode(value: impl Serialize) -> Result<Vec<u8>, ApiError> {
    serde_json::to_vec(&value)
        .map_err(|_| ApiError::Conflict("Couldn’t read this conversation.".into()))
}

fn fingerprint(value: impl Serialize) -> Result<String, ApiError> {
    Ok(URL_SAFE_NO_PAD.encode(Sha256::digest(encode(value)?)))
}

impl Frame {
    pub fn fits(&self) -> Result<bool, ApiError> {
        Ok(self.rows.len() <= MAX_FORK_ROWS && encode(self)?.len() <= MAX_FORK_BODY_BYTES)
    }

    pub fn bytes(&self) -> Result<Vec<u8>, ApiError> {
        if !self.fits()? {
            return Err(ApiError::Conflict(
                "This conversation is too large to share. Start a shorter branch.".into(),
            ));
        }
        encode(self)
    }

    pub fn anchor(&self, count: usize) -> Result<String, ApiError> {
        let rows = self
            .rows
            .get(..count)
            .ok_or_else(|| ApiError::Conflict("Shared history is incomplete.".into()))?;
        fingerprint(rows.iter().map(|r| (r.role, &r.text)).collect::<Vec<_>>())
    }

    pub fn count(&self) -> usize {
        self.rows
            .iter()
            .take_while(|r| r.complete || r.role == ForkRole::User)
            .count()
    }

    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }

    pub fn reviewed(&self, source: &Source) -> bool {
        self.anchor(source.count)
            .is_ok_and(|value| value == source.prefix)
    }
}

pub(super) fn shareable(chat: &Chat) -> bool {
    !(chat.no_project
        || chat.temporary
        || chat.automation_run_id.is_some()
        || chat.status == ChatStatus::Archived)
}

pub(super) fn assemble(
    chat: &Chat,
    messages: &[ChatMessage],
    running: bool,
    title: Option<&str>,
) -> Result<Frame, ApiError> {
    let rows = project_rows(messages, running);
    let title = title
        .or(chat.title.as_deref())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Shared session")
        .chars()
        .take(200)
        .collect::<String>();
    let revision = fingerprint((&title, &rows))?;
    Ok(Frame {
        title,
        rows,
        revision,
    })
}

pub(super) async fn snapshot(
    ctx: &AppCtx,
    id: &str,
    project: Option<&str>,
    title: Option<&str>,
) -> Result<Frame, ApiError> {
    let manager = &ctx.chat.chat_manager;
    let chat = manager
        .try_get_chat(id)
        .map_err(|_| unreadable())?
        .ok_or_else(ApiError::chat_not_found)?;
    if project.is_some_and(|p| p != chat.project_id) || !shareable(&chat) {
        return Err(ApiError::Conflict(
            "Open an active project session to share.".into(),
        ));
    }
    let messages = manager
        .try_get_messages(id, false)
        .await
        .map_err(|_| unreadable())?;
    let frame = assemble(&chat, &messages, manager.is_chat_working(id), title)?;
    if frame.rows.first().is_none_or(|r| r.role != ForkRole::User) {
        return Err(ApiError::Conflict(
            "Send a message before sharing this session.".into(),
        ));
    }
    frame.bytes()?;
    Ok(frame)
}

fn unreadable() -> ApiError {
    ApiError::Unavailable("Couldn’t read this conversation. Try again.".into())
}

#[cfg(test)]
mod tests;
