//! Validated early-boot transcript tail for the desktop shell.
//!
//! Serves the newest visible messages from an already-persisted, live-stamp-validated
//! `TailStore` entry so the UI can paint readable, accurate messages before the full
//! interactive shell bundle finishes mounting. Returns `204 No Content` whenever the
//! chat is missing, archived, or its tail fails live validation.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use mainframe_acp::encoder::{EncodedItem, ItemRole};
use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::chat::{Chat, ChatStatus};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ctx::AppCtx;
use crate::respond::ok;

const DEFAULT_TURNS: usize = 10;
const MAX_BOOT_ROWS: usize = 6;

#[derive(Deserialize)]
struct BootTailQuery {
    turns: Option<usize>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct BootTailPayload {
    chat_id: String,
    adapter_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cwd: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    has_more: bool,
    messages: Vec<BootTailMessage>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct BootTailMessage {
    id: String,
    role: &'static str,
    blocks: Vec<BootTailBlock>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
enum BootTailBlock {
    Text { text: String },
    Tool { title: String, status: String },
}

fn container_id(items: &[EncodedItem]) -> Option<String> {
    for item in items {
        let meta = match item {
            EncodedItem::Message { meta, .. }
            | EncodedItem::Thought { meta, .. }
            | EncodedItem::ToolCall { meta, .. } => meta.as_ref(),
        };
        if let Some(id) = meta
            .and_then(|v| v.get(MAINFRAME_META_NAMESPACE))
            .and_then(|v| v.get("containerId"))
            .and_then(Value::as_str)
        {
            return Some(id.to_owned());
        }
    }
    items.first().map(|item| item.id().to_owned())
}

fn is_system_or_absorbed(items: &[EncodedItem]) -> bool {
    items.iter().any(|item| {
        let meta = match item {
            EncodedItem::Message { meta, .. }
            | EncodedItem::Thought { meta, .. }
            | EncodedItem::ToolCall { meta, .. } => meta.as_ref(),
        };
        let Some(ns) = meta.and_then(|v| v.get(MAINFRAME_META_NAMESPACE)) else {
            return false;
        };
        if ns.get("kind").and_then(Value::as_str) == Some("system") {
            return true;
        }
        ns.get("parentToolCallId").and_then(Value::as_str).is_some()
    })
}

fn project_container(items: &[EncodedItem]) -> Option<BootTailMessage> {
    if items.is_empty() || is_system_or_absorbed(items) {
        return None;
    }
    let role = match items.first()? {
        EncodedItem::Message {
            role: ItemRole::User,
            ..
        } => "user",
        _ => "assistant",
    };
    let mut blocks = Vec::new();
    for item in items {
        match item {
            EncodedItem::Message { content, .. } => {
                for block in content {
                    if let ContentBlock::Text { text, .. } = block
                        && !text.trim().is_empty()
                    {
                        blocks.push(BootTailBlock::Text { text: text.clone() });
                    }
                }
            }
            EncodedItem::ToolCall { title, status, .. } => {
                let status_str = serde_json::to_value(status)
                    .ok()
                    .and_then(|v| v.as_str().map(str::to_owned))
                    .unwrap_or_else(|| "completed".to_owned());
                blocks.push(BootTailBlock::Tool {
                    title: title.clone(),
                    status: status_str,
                });
            }
            EncodedItem::Thought { .. } => {}
        }
    }
    if blocks.is_empty() {
        return None;
    }
    Some(BootTailMessage {
        id: container_id(items)?,
        role,
        blocks,
    })
}

fn project_tail_rows(containers: &[Vec<EncodedItem>], max_rows: usize) -> Vec<BootTailMessage> {
    let mut rows: Vec<BootTailMessage> = containers
        .iter()
        .rev()
        .filter_map(|items| project_container(items))
        .take(max_rows)
        .collect();
    rows.reverse();
    rows
}

async fn resolve_cwd(ctx: &AppCtx, chat: &Chat) -> Option<String> {
    if let Some(worktree) = chat.worktree_path.as_ref().filter(|p| !p.is_empty()) {
        return Some(worktree.clone());
    }
    if chat.no_project {
        return chat.scratch_path.clone().filter(|p| !p.is_empty());
    }
    let project_id = chat.project_id.clone();
    ctx.core
        .db
        .call(move |db| db.projects.get(&project_id))
        .await
        .ok()
        .flatten()
        .map(|project| project.path)
}

async fn boot_tail(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    Query(query): Query<BootTailQuery>,
) -> Response {
    let chat = match ctx.chat.chat_manager.try_get_chat(&id) {
        Ok(Some(chat)) if chat.status != ChatStatus::Archived => chat,
        _ => return StatusCode::NO_CONTENT.into_response(),
    };
    let turns = query.turns.unwrap_or(DEFAULT_TURNS).clamp(2, 50);
    let Some(tail) = ctx
        .chat
        .facade_hub
        .validated_tail(&ctx.chat.chat_manager, &id, turns)
        .await
    else {
        return StatusCode::NO_CONTENT.into_response();
    };
    let messages = project_tail_rows(tail.containers(), MAX_BOOT_ROWS);
    if messages.is_empty() {
        return StatusCode::NO_CONTENT.into_response();
    }
    let cwd = resolve_cwd(&ctx, &chat).await;
    ok(BootTailPayload {
        chat_id: chat.id,
        adapter_id: chat.adapter_id,
        cwd,
        title: chat.title,
        has_more: tail.history().has_more,
        messages,
    })
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/chats/{id}/boot-tail", get(boot_tail))
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_types::acp::tool_call::{ToolCallStatus, ToolKind};
    use serde_json::json;

    fn text_msg(container: &str, role: ItemRole, text: &str) -> Vec<EncodedItem> {
        vec![EncodedItem::Message {
            id: format!("message:0:top:{container}"),
            role,
            content: vec![ContentBlock::Text {
                text: text.to_owned(),
                meta: None,
            }],
            meta: Some(json!({ MAINFRAME_META_NAMESPACE: { "containerId": container } })),
        }]
    }

    #[test]
    fn projects_newest_visible_rows_in_chronological_order() {
        let mut containers = Vec::new();
        for idx in 1..=8 {
            let role = if idx % 2 == 1 {
                ItemRole::User
            } else {
                ItemRole::Agent
            };
            containers.push(text_msg(&format!("m{idx}"), role, &format!("msg {idx}")));
        }
        let rows = project_tail_rows(&containers, 3);
        let ids: Vec<&str> = rows.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, vec!["m6", "m7", "m8"]);
        assert_eq!(rows[0].role, "assistant");
        assert_eq!(rows[1].role, "user");
        assert_eq!(rows[2].role, "assistant");
    }

    #[test]
    fn skips_subagent_and_empty_containers_and_keeps_tool_blocks() {
        let subagent = vec![EncodedItem::Message {
            id: "message:0:sub:s1".to_owned(),
            role: ItemRole::Agent,
            content: vec![ContentBlock::Text {
                text: "hidden subagent".to_owned(),
                meta: None,
            }],
            meta: Some(json!({
                MAINFRAME_META_NAMESPACE: { "containerId": "s1", "parentToolCallId": "tool:t1" }
            })),
        }];
        let tool_and_text = vec![
            EncodedItem::ToolCall {
                id: "tool:t2".to_owned(),
                title: "Read src/app.rs".to_owned(),
                kind: ToolKind::Read,
                status: ToolCallStatus::Completed,
                raw_input: json!({}),
                content: vec![],
                meta: Some(json!({ MAINFRAME_META_NAMESPACE: { "containerId": "a2" } })),
            },
            EncodedItem::Message {
                id: "message:1:top:a2".to_owned(),
                role: ItemRole::Agent,
                content: vec![ContentBlock::Text {
                    text: "Done".to_owned(),
                    meta: None,
                }],
                meta: Some(json!({ MAINFRAME_META_NAMESPACE: { "containerId": "a2" } })),
            },
        ];
        let rows = project_tail_rows(&[subagent, tool_and_text], 6);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "a2");
        assert_eq!(rows[0].blocks.len(), 2);
    }
}
