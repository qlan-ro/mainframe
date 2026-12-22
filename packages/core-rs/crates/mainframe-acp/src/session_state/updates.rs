//! Single-item `SessionUpdate` construction — creation and clearing. The
//! comparison logic that decides WHETHER two snapshots differ lives in the
//! parent module (`revise_update`, `content_revision`) and `chunks.rs`; this
//! module only builds the update for a single, already-decided item.

use mainframe_types::acp::content::ContentChunk;
use mainframe_types::acp::extensions::ITEM_CREATED_META_KEY;
use mainframe_types::acp::tool_call::ToolCallUpdate;
use mainframe_types::acp::update::{MessageUpsert, SessionUpdate};
use serde_json::{Value, json};

use crate::encoder::{EncodedItem, ItemRole};
use crate::namespace::merge_namespace;

/// The clearing upsert for a vanished item: content replaced with the empty
/// list and meta explicitly cleared (patch semantics: `Some(Some(_))`
/// replaces, `Some(None)` wires as `null`). Both halves are the signal —
/// empty content alone also describes an item whose entire payload is its
/// meta (a skill-loaded or compaction pill), which the client must render,
/// not delete. Should the item later reappear it is a fresh creation; the
/// clear removed it from state. `None` for a tool call or a compaction, which
/// ACP cannot remove.
pub(crate) fn clear_update(item: &EncodedItem) -> Option<SessionUpdate> {
    let (id, role, is_thought) = match item {
        _ if crate::compaction::marker_id(item).is_some() => return None,
        EncodedItem::ToolCall { .. } => return None,
        EncodedItem::Message { id, role, .. } => (id, *role, false),
        EncodedItem::Thought { id, .. } => (id, ItemRole::Agent, true),
    };
    Some(upsert_variant(role, is_thought)(MessageUpsert {
        message_id: id.clone(),
        content: create_patch(Some(Vec::new())),
        meta: Some(None),
    }))
}

pub(super) fn message_variant(
    role: ItemRole,
    is_thought: bool,
) -> fn(ContentChunk) -> SessionUpdate {
    match (role, is_thought) {
        (_, true) => SessionUpdate::AgentThoughtChunk,
        (ItemRole::User, false) => SessionUpdate::UserMessageChunk,
        (ItemRole::Agent, false) => SessionUpdate::AgentMessageChunk,
    }
}

pub(super) fn upsert_variant(
    role: ItemRole,
    is_thought: bool,
) -> fn(MessageUpsert) -> SessionUpdate {
    match (role, is_thought) {
        (_, true) => SessionUpdate::AgentThought,
        (ItemRole::User, false) => SessionUpdate::UserMessage,
        (ItemRole::Agent, false) => SessionUpdate::AgentMessage,
    }
}

/// `Option<T> -> Option<Option<T>>`: `Some` creates/replaces, `None` omits
/// (the patch field stays unchanged). Revision `_meta` goes through
/// `meta_patch` instead, which patches key by key.
pub(super) fn create_patch<T>(value: Option<T>) -> Option<Option<T>> {
    value.map(Some)
}

/// Stamps `_meta["_mainframe.dev"].created: true`: every live creation and
/// every resume replay frame goes through `create_update`, so the marker
/// exactly means "this frame is the item's complete first state" — nothing else
/// in this module sets it.
fn created_meta(meta: &Option<Value>) -> Option<Option<Value>> {
    Some(Some(merge_namespace(
        meta.clone(),
        json!({ ITEM_CREATED_META_KEY: true }),
    )))
}

pub(crate) fn create_update(item: &EncodedItem) -> SessionUpdate {
    if let Some(id) = crate::compaction::marker_id(item) {
        return crate::compaction::marker_created(id, item);
    }
    match item {
        EncodedItem::Message {
            id,
            role,
            content,
            meta,
        } => upsert_variant(*role, false)(MessageUpsert {
            message_id: id.clone(),
            content: create_patch(Some(content.clone())),
            meta: created_meta(meta),
        }),
        EncodedItem::Thought { id, content, meta } => {
            upsert_variant(ItemRole::Agent, true)(MessageUpsert {
                message_id: id.clone(),
                content: create_patch(Some(content.clone())),
                meta: created_meta(meta),
            })
        }
        EncodedItem::ToolCall {
            id,
            title,
            kind,
            status,
            raw_input,
            content,
            meta,
        } => SessionUpdate::ToolCallUpdate(ToolCallUpdate {
            tool_call_id: id.clone(),
            title: create_patch(Some(title.clone())),
            kind: create_patch(Some(*kind)),
            status: create_patch(Some(*status)),
            content: create_patch((!content.is_empty()).then(|| content.clone())),
            locations: None,
            raw_input: create_patch(Some(raw_input.clone())),
            raw_output: None,
            capabilities: None,
            meta: created_meta(meta),
        }),
    }
}
