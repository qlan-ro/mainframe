//! A private fork of a shared conversation: the text snapshot a viewer
//! imports and the read-only history it becomes on their own worker.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::chat::{Chat, ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use crate::content::LeafContent;
use crate::moved_state::MovedState;
use crate::session_move::MovedFrom;
use crate::time::to_iso8601;

/// The native-session adapter id whose transcript is an imported snapshot.
/// No adapter registers it, so it never runs and can never be selected.
pub const IMPORTED_HISTORY_ADAPTER_ID: &str = "imported-history";
pub const IMPORTED_HISTORY_NAME: &str = "Shared conversation";
/// The tool every copied step is shown as. No provider or client acts on it, so
/// a copied step can't pass for a call that ran here.
pub const IMPORTED_STEP_TOOL: &str = "imported_step";
pub const MAX_FORK_ROWS: usize = 5000;
pub const MAX_FORK_BODY_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ForkRole {
    User,
    Assistant,
    Tool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ForkRow {
    pub role: ForkRole,
    pub text: String,
    pub complete: bool,
    /// When it was said. Without one it takes the time of the import.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrivateForkRequest {
    pub request_id: String,
    pub title: String,
    #[serde(default)]
    pub adapter_id: Option<String>,
    pub rows: Vec<ForkRow>,
}

/// One stored row of the imported history.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportedRow {
    pub role: ForkRole,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
}

/// The worktree a moved chat opens in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MovedCheckout {
    pub move_id: String,
    pub worktree_path: String,
    pub branch: Option<String>,
    pub from: MovedFrom,
    /// `None` for a chat of another person, which starts under the defaults here.
    pub state: Option<MovedState>,
}

/// What the store needs to create the fork; `rows` are already completed turns.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewPrivateFork {
    pub continuation: Option<MovedCheckout>,
    pub request_id: String,
    pub title: String,
    pub rows: Vec<ImportedRow>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PrivateForkOutcome {
    pub chat: Chat,
    /// False when an earlier request with the same id already made it.
    pub created: bool,
}

/// The rows through the last completed turn: the turn holding the first
/// in-flight row and everything after it are dropped, then any trailing user
/// rows with no reply.
pub fn completed_turns(rows: &[ForkRow]) -> Vec<ImportedRow> {
    let end = match rows.iter().position(|row| !row.complete) {
        Some(in_flight) => rows[..in_flight]
            .iter()
            .rposition(|row| row.role == ForkRole::User)
            .unwrap_or(0),
        None => rows.len(),
    };
    let mut kept: Vec<ImportedRow> = rows[..end]
        .iter()
        .filter(|row| !row.text.trim().is_empty())
        .map(|row| ImportedRow {
            role: row.role,
            text: row.text.clone(),
            timestamp: row.timestamp.as_deref().and_then(known_time),
        })
        .collect();
    while kept.last().is_some_and(|row| row.role == ForkRole::User) {
        kept.pop();
    }
    kept
}

/// `None` for text that is no time, which a client could not show.
fn known_time(text: &str) -> Option<String> {
    let time = chrono::DateTime::parse_from_rfc3339(text).ok()?;
    Some(to_iso8601(time.to_utc()))
}

/// The id of the message made from row `index`.
pub fn imported_message_id(import_id: &str, index: usize) -> String {
    format!("{import_id}-{index}")
}

/// The imported history as messages. A tool row becomes an [`IMPORTED_STEP_TOOL`]
/// step with its output as text; the request that moved the chat is left out. The
/// transcript joins one turn's texts as they are, so each ends its own paragraph.
pub fn imported_messages(
    import_id: &str,
    chat_id: &str,
    imported_at: &str,
    rows: &[ImportedRow],
) -> Vec<ChatMessage> {
    rows.iter()
        .enumerate()
        .map(|(index, row)| {
            let id = imported_message_id(import_id, index);
            ChatMessage {
                chat_id: chat_id.to_string(),
                r#type: match row.role {
                    ForkRole::User => ChatMessageType::User,
                    ForkRole::Assistant | ForkRole::Tool => ChatMessageType::Assistant,
                },
                content: match row.role {
                    ForkRole::Tool => imported_step(&id, &row.text),
                    _ => vec![said(row, rows.get(index + 1))],
                },
                timestamp: row.timestamp.as_deref().unwrap_or(imported_at).to_string(),
                metadata: None,
                id,
            }
        })
        .collect()
}

fn said(row: &ImportedRow, next: Option<&ImportedRow>) -> MessageContent {
    let joined = replies(row) && next.is_some_and(replies);
    MessageContent::Leaf(LeafContent::Text {
        text: format!("{}{}", row.text, if joined { "\n\n" } else { "" }),
        parent_tool_use_id: None,
    })
}

/// A tool row holds the tool's name, then its output from the second line on.
fn imported_step(id: &str, text: &str) -> Vec<MessageContent> {
    let (name, output) = text.split_once('\n').unwrap_or((text, ""));
    vec![
        MessageContent::Node(MessageContentNode::ToolUse {
            timing: None,
            command_execution: None,
            id: id.to_string(),
            name: IMPORTED_STEP_TOOL.to_string(),
            input: HashMap::from([("tool".to_string(), serde_json::json!(name))]),
            parent_tool_use_id: None,
        }),
        MessageContent::Node(MessageContentNode::ToolResult {
            tool_use_id: id.to_string(),
            content: output.to_string(),
            is_error: false,
            denied: false,
            interrupted: false,
            structured_patch: None,
            original_file: None,
            modified_file: None,
            images: Vec::new(),
            parent_tool_use_id: None,
        }),
    ]
}

fn replies(row: &ImportedRow) -> bool {
    row.role != ForkRole::User
}

#[cfg(test)]
#[path = "private_fork_tests.rs"]
mod tests;
