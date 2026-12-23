//! `GET /shared-bot/sessions[/{id}]`: every member with access reads every
//! conversation of the bot, as text rows. Tool rows name the tool only.

use std::collections::HashSet;
use std::sync::Arc;

use axum::Extension;
use axum::extract::{Path, Query, State};
use axum::response::Response;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use mainframe_db::shared_bots::{self, SharedSession};
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;
use mainframe_types::private_fork::ForkRole;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};

use super::access::Access;
use super::control::{self, Ask};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

#[derive(Debug, PartialEq, Eq, Serialize)]
pub(super) struct Row {
    role: ForkRole,
    text: String,
    complete: bool,
}

/// One conversation in the list, with what its run is doing.
#[derive(Serialize)]
struct Listed {
    #[serde(flatten)]
    session: SharedSession,
    running: bool,
    waiting: bool,
}

#[derive(Serialize)]
struct Detail {
    #[serde(flatten)]
    session: SharedSession,
    running: bool,
    waiting: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    permission: Option<Ask>,
    rows: Vec<Row>,
}

#[derive(Deserialize)]
pub(super) struct Known {
    revision: Option<String>,
}

impl Detail {
    /// Covers everything this reader is shown, their own permission request included.
    fn revision(&self) -> Result<String, ApiError> {
        let shown = serde_json::to_vec(self)
            .map_err(|error| ApiError::internal("shared conversation revision", error))?;
        Ok(URL_SAFE_NO_PAD.encode(&Sha256::digest(shown)[..18]))
    }
}

pub(super) fn is_running(ctx: &AppCtx, chat_id: &str) -> bool {
    let manager = &ctx.chat.chat_manager;
    manager.is_chat_working(chat_id) || !manager.get_queued_for_chat(chat_id).is_empty()
}

pub(super) async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
) -> Result<Response, ApiError> {
    let bot = access.bot.id.clone();
    let sessions = ctx
        .core
        .db
        .call(move |db| shared_bots::sessions(db.connection(), &bot))
        .await?;
    let listed: Vec<Listed> = sessions
        .into_iter()
        .map(|(session, chat_id)| Listed {
            session,
            running: is_running(&ctx, &chat_id),
            waiting: control::pending(&ctx, &chat_id, false).0,
        })
        .collect();
    Ok(ok(listed))
}

pub(super) async fn read(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
    Path(id): Path<String>,
    Query(known): Query<Known>,
) -> Result<Response, ApiError> {
    let bot = access.bot.id.clone();
    let (session, chat_id) = ctx
        .core
        .db
        .call(move |db| shared_bots::session(db.connection(), &bot, &id))
        .await?
        .ok_or_else(|| ApiError::NotFound("Conversation not found".into()))?;
    let manager = &ctx.chat.chat_manager;
    let running = is_running(&ctx, &chat_id);
    let messages = manager.get_messages(&chat_id).await;
    let initiator = session.membership_id == access.membership_id;
    let (waiting, permission) = control::pending(&ctx, &chat_id, initiator);
    let detail = Detail {
        session,
        running,
        waiting,
        permission,
        rows: rows(&messages, running),
    };
    let revision = detail.revision()?;
    if known.revision.as_ref() == Some(&revision) {
        return Ok(ok(json!({ "unchanged": true, "revision": revision })));
    }
    Ok(ok(Revised { revision, detail }))
}

#[derive(Serialize)]
struct Revised {
    revision: String,
    #[serde(flatten)]
    detail: Detail,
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

/// The transcript as user, assistant and tool rows. While a turn runs, its
/// replies are incomplete and so is each tool still waiting for a result.
pub(super) fn rows(messages: &[ChatMessage], running: bool) -> Vec<Row> {
    let finished = finished_tools(messages);
    let current = messages
        .iter()
        .rposition(|message| message.r#type == ChatMessageType::User)
        .unwrap_or(0);
    let mut rows = Vec::new();
    for (index, message) in messages.iter().enumerate() {
        let settled = !running || index < current;
        match message.r#type {
            ChatMessageType::User => push_text(&mut rows, ForkRole::User, &message.content, true),
            ChatMessageType::Assistant | ChatMessageType::ToolUse => {
                for item in &message.content {
                    match item {
                        MessageContent::Node(MessageContentNode::ToolUse { id, name, .. }) => {
                            rows.push(Row {
                                role: ForkRole::Tool,
                                text: name.clone(),
                                complete: settled || finished.contains(id.as_str()),
                            });
                        }
                        MessageContent::Leaf(_) => {
                            push_text(
                                &mut rows,
                                ForkRole::Assistant,
                                std::slice::from_ref(item),
                                settled,
                            );
                        }
                        MessageContent::Node(_) => {}
                    }
                }
            }
            _ => {}
        }
    }
    rows
}

fn push_text(rows: &mut Vec<Row>, role: ForkRole, content: &[MessageContent], complete: bool) {
    let text = text_of(content);
    if !text.is_empty() {
        rows.push(Row {
            role,
            text,
            complete,
        });
    }
}
