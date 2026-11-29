//! The canonical encoder: `DisplayMessage[] → ACP item list`. Pure function —
//! same input always produces the same output — so live streaming and history
//! replay encode identically by construction, and the diff engine
//! (`session_state.rs`) can be tested by feeding it two encoder snapshots
//! directly.
//!
//! Subagent/task content (`DisplayNode::TaskGroup`) flattens to tool-call items
//! carrying a `_meta` parent relation instead of nesting — the facade has no
//! `task_group`. Text/thinking/image leaves under one container id accumulate
//! into an item's ordered block list, and that item sits at the position of its
//! FIRST contribution. A run of leaves interrupted by a tool call, a subagent
//! task, or the other leaf kind closes there and resumes as a new *segment*
//! item after it (`accum.rs`), so a turn that alternates prose and tools keeps
//! source order rather than hoisting every paragraph above every tool.
//! Invariant: a block list never holds two adjacent text blocks — text
//! coalesces into the trailing text block — so the diff engine's chunk appends
//! are lossless under the client's trailing-text coalescing rule.
//!
//! Every item carries an `ItemMeta` under `_meta["_mainframe.dev"]`: timestamp,
//! container id, the raw `DisplayMessage.metadata` map, error/system markers,
//! tool-group membership, and subagent attribution — the display fidelity the
//! core ACP grammar has no fields for. Hidden-category tool calls are not
//! encoded at all: the legacy renderer never shows them, and an item without
//! its category could not be hidden client-side.

use std::collections::HashMap;

use mainframe_types::content::LeafContent;
use mainframe_types::display::{
    DisplayContent, DisplayMessage, DisplayMessageType, DisplayNode, StreamingLeafKind,
    ToolCallResult, ToolCategory,
};

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{
    ItemContainerKind, ItemMeta, MAINFRAME_META_NAMESPACE, SkillLoadedMeta,
};
use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallStatus, ToolKind};
use serde_json::{Value, json};

mod accum;
mod content;
pub mod delta;
mod idle_marker;
mod presentation;
mod result_content;
mod subagent_preview;
mod tool_call;
pub mod turns;
use content::encode_content;
use result_content::result_content;
pub use subagent_preview::SUBAGENT_PREVIEW_STEPS;
use tool_call::{encode_tool_group, task_group_item, tool_call_item};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ItemRole {
    User,
    Agent,
}

/// One encoded item, addressed by [`EncodedItem::id`]. The diff engine compares
/// two `Vec<EncodedItem>` snapshots by id to decide chunk-append vs.
/// full-revision vs. patch.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub enum EncodedItem {
    Message {
        id: String,
        role: ItemRole,
        content: Vec<ContentBlock>,
        meta: Option<Value>,
    },
    Thought {
        id: String,
        content: Vec<ContentBlock>,
        meta: Option<Value>,
    },
    ToolCall {
        id: String,
        title: String,
        kind: ToolKind,
        status: ToolCallStatus,
        raw_input: Value,
        content: Vec<ToolCallContent>,
        meta: Option<Value>,
    },
}

impl EncodedItem {
    pub fn id(&self) -> &str {
        match self {
            Self::Message { id, .. } | Self::Thought { id, .. } | Self::ToolCall { id, .. } => id,
        }
    }
}

/// The per-container context every item inherits: the reaggregation key,
/// the display timestamp, the raw metadata map, and the parent relation.
#[derive(Clone)]
struct Container<'a> {
    presentation_sources: &'a presentation::SourceMap,
    path: Vec<usize>,
    id: &'a str,
    timestamp: &'a str,
    kind: Option<ItemContainerKind>,
    message_meta: Option<&'a HashMap<String, Value>>,
    parent_tool_call_id: Option<&'a str>,
}

impl Container<'_> {
    fn base_meta(&self) -> ItemMeta {
        ItemMeta {
            timestamp: Some(self.timestamp.to_string()),
            container_id: Some(self.id.to_string()),
            parent_tool_call_id: self.parent_tool_call_id.map(|id| format!("tool:{id}")),
            kind: self.kind,
            message_meta: presentation::legacy_meta(self.message_meta),
            ..ItemMeta::default()
        }
    }
}

fn wrap_meta(meta: ItemMeta) -> Option<Value> {
    serde_json::to_value(meta)
        .ok()
        .map(|value| json!({ MAINFRAME_META_NAMESPACE: value }))
}

/// Queued turns render from the `queue_state` snapshot, not the transcript —
/// the encoder drops them so a dequeue is a plain create at the tail instead of
/// a reorder the wire cannot express.
fn is_queued(message: &DisplayMessage) -> bool {
    message
        .metadata
        .as_ref()
        .and_then(|meta| meta.get("queued"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

/// Encode a `DisplayMessage[]` snapshot into the ACP item list.
pub fn encode(messages: &[DisplayMessage]) -> Vec<EncodedItem> {
    encode_messages(messages, None)
}

/// Like `encode`, but for the last non-queued top-level container, marks
/// whichever accumulator segment is still open at `finish` with
/// `ItemMeta.streaming: true` when its kind matches `streaming` — the item the
/// partial-message overlay currently backs. `handle_display_revision` calls
/// this for live revisions; `dispatch_resume` calls it too, since a resume
/// snapshot carries the same overlay a live revision would — `streaming: None`
/// makes the output equal to `encode`'s, so a no-overlay resume is unaffected.
pub fn encode_revision(
    messages: &[DisplayMessage],
    streaming: Option<StreamingLeafKind>,
) -> Vec<EncodedItem> {
    encode_messages(messages, streaming)
}

fn encode_messages(
    messages: &[DisplayMessage],
    streaming: Option<StreamingLeafKind>,
) -> Vec<EncodedItem> {
    encode_containers(messages, streaming)
        .into_iter()
        .flatten()
        .collect()
}

#[cfg(test)]
thread_local! { pub(crate) static ENCODED_CONTAINERS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) }; }

/// Encode one top-level container (a single `DisplayMessage`) into its items —
/// empty for a queued message. `streaming`, when `Some`, marks whichever leaf
/// accumulator segment is still open at `finish`, exactly as `encode_content`
/// already does for a whole-snapshot call; the caller (`encode_containers`) is
/// the one that decides WHICH container gets a non-`None` value here.
pub fn encode_container(
    message: &DisplayMessage,
    streaming: Option<StreamingLeafKind>,
) -> Vec<EncodedItem> {
    let mut out = encode_container_full(message, streaming);
    subagent_preview::trim(&mut out);
    out
}

/// [`encode_container`] with every sub-agent step: what the Agent tab and an
/// expanded card read (`history_around` with descendants). The main
/// transcript's cards carry only their last steps.
pub fn encode_container_full(
    message: &DisplayMessage,
    streaming: Option<StreamingLeafKind>,
) -> Vec<EncodedItem> {
    #[cfg(test)]
    ENCODED_CONTAINERS.with(|count| count.set(count.get() + 1));
    if is_queued(message) {
        return Vec::new();
    }
    let mut out = Vec::new();
    let sources = presentation::read_sources(message);
    let container = Container {
        presentation_sources: &sources,
        path: Vec::new(),
        id: &message.id,
        timestamp: &message.timestamp,
        kind: kind_for(message.r#type),
        message_meta: message.metadata.as_ref(),
        parent_tool_call_id: None,
    };
    encode_content(
        &message.content,
        &container,
        role_for(message.r#type),
        &mut out,
        streaming,
    );
    debug_assert_eq!(
        out.iter()
            .map(EncodedItem::id)
            .collect::<std::collections::HashSet<_>>()
            .len(),
        out.len(),
        "duplicate ACP item IDs"
    );
    out
}

/// Encode every top-level container separately, one item list per input
/// message, in the same order. `streaming` lands on the last non-queued
/// container only — the "last non-queued container" rule the chat-side
/// projector's contract also relies on. `encode_messages` is the flattened form
/// of this, so the full and incremental paths share one encoder.
pub fn encode_containers(
    messages: &[DisplayMessage],
    streaming: Option<StreamingLeafKind>,
) -> Vec<Vec<EncodedItem>> {
    let last = messages.iter().rposition(|m| !is_queued(m));
    let mut containers: Vec<Vec<EncodedItem>> = messages
        .iter()
        .enumerate()
        .map(|(index, message)| {
            let leaf_kind = if Some(index) == last { streaming } else { None };
            encode_container(message, leaf_kind)
        })
        .collect();
    turns::annotate_all(messages, &mut containers);
    containers
}

/// The encoder's entry points without turn stamps: what the encoder tests pin
/// (`encoder/turns_tests.rs` covers the stamps).
#[cfg(test)]
pub(crate) mod unstamped {
    use super::*;

    pub(crate) fn encode_containers(
        messages: &[DisplayMessage],
        streaming: Option<StreamingLeafKind>,
    ) -> Vec<Vec<EncodedItem>> {
        let last = messages.iter().rposition(|m| !is_queued(m));
        messages
            .iter()
            .enumerate()
            .map(|(i, message)| encode_container(message, streaming.filter(|_| Some(i) == last)))
            .collect()
    }
    pub(crate) fn encode_revision(
        messages: &[DisplayMessage],
        streaming: Option<StreamingLeafKind>,
    ) -> Vec<EncodedItem> {
        encode_containers(messages, streaming)
            .into_iter()
            .flatten()
            .collect()
    }
    pub(crate) fn encode(messages: &[DisplayMessage]) -> Vec<EncodedItem> {
        encode_revision(messages, None)
    }
}

fn role_for(t: DisplayMessageType) -> ItemRole {
    match t {
        DisplayMessageType::User => ItemRole::User,
        _ => ItemRole::Agent,
    }
}

fn kind_for(t: DisplayMessageType) -> Option<ItemContainerKind> {
    match t {
        DisplayMessageType::System => Some(ItemContainerKind::System),
        DisplayMessageType::Error => Some(ItemContainerKind::Error),
        _ => None,
    }
}

#[cfg(test)]
#[path = "encoder_tests.rs"]
mod tests;
