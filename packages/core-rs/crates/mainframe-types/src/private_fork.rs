//! A private fork of a shared conversation: the text snapshot a viewer
//! imports and the read-only history it becomes on their own worker.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::chat::{Chat, ChatMessage, ChatMessageType, MessageContent};
use crate::content::LeafContent;

/// The native-session adapter id whose transcript is an imported snapshot.
/// No adapter registers it, so it never runs and can never be selected.
pub const IMPORTED_HISTORY_ADAPTER_ID: &str = "imported-history";
pub const IMPORTED_HISTORY_NAME: &str = "Shared conversation";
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
}

/// The worktree a moved chat opens in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MovedCheckout {
    pub move_id: String,
    pub worktree_path: String,
    pub branch: Option<String>,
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
        })
        .collect();
    while kept.last().is_some_and(|row| row.role == ForkRole::User) {
        kept.pop();
    }
    kept
}

/// The imported history as plain text messages. Tool rows stay text on the
/// assistant side: nothing in an import is ever a tool call or a result. The
/// transcript joins one turn's texts as they are, so each ends its own paragraph.
pub fn imported_messages(
    import_id: &str,
    chat_id: &str,
    timestamp: &str,
    rows: &[ImportedRow],
) -> Vec<ChatMessage> {
    rows.iter()
        .enumerate()
        .map(|(index, row)| ChatMessage {
            id: format!("{import_id}-{index}"),
            chat_id: chat_id.to_string(),
            r#type: match row.role {
                ForkRole::User => ChatMessageType::User,
                ForkRole::Assistant | ForkRole::Tool => ChatMessageType::Assistant,
            },
            content: vec![MessageContent::Leaf(LeafContent::Text {
                text: if rows
                    .get(index + 1)
                    .is_some_and(|next| replies(row) && replies(next))
                {
                    format!("{}\n\n", row.text)
                } else {
                    row.text.clone()
                },
                parent_tool_use_id: None,
            })],
            timestamp: timestamp.to_string(),
            metadata: (row.role == ForkRole::Tool)
                .then(|| HashMap::from([("importedRole".to_string(), serde_json::json!("tool"))])),
        })
        .collect()
}

fn replies(row: &ImportedRow) -> bool {
    row.role != ForkRole::User
}

#[cfg(test)]
#[path = "private_fork_tests.rs"]
mod tests;
