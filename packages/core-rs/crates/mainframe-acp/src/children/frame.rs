//! What the child projection reads of one item frame, live update or seeded
//! item alike, and the frames it sends.

use mainframe_types::acp::extensions::{
    CompletionStatus, ITEM_CREATED_META_KEY, MAINFRAME_META_NAMESPACE,
};
use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallStatus};
use mainframe_types::acp::update::{SessionMessage, SessionUpdate};
use serde_json::{Map, Value};

use crate::encoder::EncodedItem;

/// One update and the session it goes out on.
#[derive(Debug, Clone, PartialEq)]
pub struct ScopedUpdate {
    pub session_id: String,
    pub update: SessionUpdate,
}

impl ScopedUpdate {
    pub(super) fn new(session_id: &str, update: SessionUpdate) -> Self {
        Self {
            session_id: session_id.to_string(),
            update,
        }
    }
}

pub(super) struct View<'a> {
    pub id: &'a str,
    /// The frame's whole `_meta`, when it carries one.
    meta: Option<&'a Value>,
    /// The item's vanished-item clear: empty content and `_meta: null`.
    pub cleared: bool,
    pub tool: Option<Tool<'a>>,
}

pub(super) struct Tool<'a> {
    pub title: Option<&'a str>,
    pub status: Option<ToolCallStatus>,
    pub raw_input: Option<&'a Value>,
    pub content: Option<&'a [ToolCallContent]>,
}

impl<'a> View<'a> {
    pub fn of_update(update: &'a SessionUpdate) -> Option<Self> {
        let view = match update {
            SessionUpdate::UserMessageChunk(chunk)
            | SessionUpdate::AgentMessageChunk(chunk)
            | SessionUpdate::AgentThoughtChunk(chunk) => Self::bare(&chunk.message_id),
            SessionUpdate::ToolCallContentChunk(chunk) => Self::bare(&chunk.tool_call_id),
            SessionUpdate::UserMessage(upsert)
            | SessionUpdate::AgentMessage(upsert)
            | SessionUpdate::AgentThought(upsert) => Self {
                id: &upsert.message_id,
                meta: upsert.meta.as_ref().and_then(Option::as_ref),
                cleared: matches!(&upsert.content, Some(Some(blocks)) if blocks.is_empty())
                    && upsert.meta == Some(None),
                tool: None,
            },
            SessionUpdate::ToolCallUpdate(call) => Self {
                id: &call.tool_call_id,
                meta: call.meta.as_ref().and_then(Option::as_ref),
                cleared: false,
                tool: Some(Tool {
                    title: call.title.as_ref().and_then(Option::as_deref),
                    status: call.status.flatten(),
                    raw_input: call.raw_input.as_ref().and_then(Option::as_ref),
                    content: call.content.as_ref().and_then(Option::as_deref),
                }),
            },
            _ => return None,
        };
        Some(view)
    }

    pub fn of_item(item: &'a EncodedItem) -> Self {
        match item {
            EncodedItem::Message { id, meta, .. } | EncodedItem::Thought { id, meta, .. } => Self {
                id,
                meta: meta.as_ref(),
                cleared: false,
                tool: None,
            },
            EncodedItem::ToolCall {
                id,
                title,
                status,
                raw_input,
                content,
                meta,
                ..
            } => Self {
                id,
                meta: meta.as_ref(),
                cleared: false,
                tool: Some(Tool {
                    title: Some(title),
                    status: Some(*status),
                    raw_input: Some(raw_input),
                    content: Some(content),
                }),
            },
        }
    }

    fn bare(id: &'a str) -> Self {
        Self {
            id,
            meta: None,
            cleared: false,
            tool: None,
        }
    }

    fn namespace(&self) -> Option<&'a Map<String, Value>> {
        self.meta?.get(MAINFRAME_META_NAMESPACE)?.as_object()
    }

    /// The launching tool call this item sits under.
    pub fn parent(&self) -> Option<&'a str> {
        self.namespace()?.get("parentToolCallId")?.as_str()
    }

    pub fn is_subagent(&self) -> bool {
        self.namespace()
            .is_some_and(|ns| ns.get("subagent") == Some(&Value::Bool(true)))
    }

    /// The provider's id for a tool call: `sourceToolCallId`, else the item id
    /// without its `tool:` prefix.
    pub fn source(&self) -> &'a str {
        self.namespace()
            .and_then(|ns| ns.get("sourceToolCallId")?.as_str())
            .unwrap_or_else(|| self.id.strip_prefix("tool:").unwrap_or(self.id))
    }

    /// The first state of a new item, live or replayed.
    pub fn created(&self) -> bool {
        self.namespace()
            .is_some_and(|ns| ns.get(ITEM_CREATED_META_KEY) == Some(&Value::Bool(true)))
    }

    /// The sub-agent round an item belongs to (`turn.round`).
    pub fn round(&self) -> Option<u64> {
        self.namespace()?.get("turn")?.get("round")?.as_u64()
    }

    /// The launches whose work this item reports ended (`turn.completes`).
    pub fn completes(&self) -> Vec<(&'a str, CompletionStatus)> {
        let Some(ends) = self
            .namespace()
            .and_then(|ns| ns.get("turn")?.get("completes")?.as_array())
        else {
            return Vec::new();
        };
        ends.iter()
            .filter_map(|end| {
                let call = end.get("call")?.as_str()?;
                let status = serde_json::from_value(end.get("status")?.clone()).ok()?;
                Some((call, status))
            })
            .collect()
    }
}

/// A user-role item in a child is a message the child received, not one the
/// user wrote. Its sender is unknown, so it is omitted.
pub(super) fn received(update: SessionUpdate, child: &str) -> SessionUpdate {
    match update {
        SessionUpdate::UserMessage(upsert) => SessionUpdate::SessionMessage(SessionMessage {
            message_id: upsert.message_id,
            sender_session_id: None,
            recipient_session_id: Some(Some(child.to_string())),
            content: upsert.content,
            meta: upsert.meta,
        }),
        SessionUpdate::UserMessageChunk(chunk) => SessionUpdate::SessionMessageChunk(chunk),
        other => other,
    }
}
