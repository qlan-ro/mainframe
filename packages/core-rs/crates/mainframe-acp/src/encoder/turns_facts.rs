//! What the turn stamp reads of an encoded item, and how it is written.

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, TurnItemMeta};
use serde_json::Value;

use super::super::{EncodedItem, ItemRole};

pub(crate) fn ns(item: &EncodedItem) -> Option<&serde_json::Map<String, Value>> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => {
            meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?.as_object()
        }
    }
}

fn is_child(item: &EncodedItem) -> bool {
    ns(item).is_some_and(|ns| ns.contains_key("parentToolCallId"))
}

fn is_marker(item: &EncodedItem) -> bool {
    ns(item).is_some_and(|ns| {
        [
            "kind",
            "skillLoaded",
            "isCompacted",
            "compaction",
            "providerSwitch",
            "errorText",
        ]
        .iter()
        .any(|key| ns.contains_key(*key))
    })
}

/// What an item is to the role pass: all `stamps` reads of it, so a caller
/// can keep these instead of the encoded items (`LiveTurns`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Fact {
    /// A user message: the prompt, or a steered one.
    Prompt,
    Marker,
    /// A sub-agent's own step or prose.
    Child,
    /// The agent's own prose.
    Prose,
    /// The agent's own thinking or tool call.
    Step,
}

pub(crate) fn fact(item: &EncodedItem) -> Fact {
    match item {
        EncodedItem::Message {
            role: ItemRole::User,
            ..
        } => Fact::Prompt,
        _ if is_marker(item) => Fact::Marker,
        _ if is_child(item) => Fact::Child,
        EncodedItem::Message { .. } => Fact::Prose,
        _ => Fact::Step,
    }
}

/// The stamp `annotate` left on `item`, if any.
pub(crate) fn stamp_of(item: &EncodedItem) -> Option<TurnItemMeta> {
    serde_json::from_value(ns(item)?.get("turn")?.clone()).ok()
}

pub(crate) fn stamp(item: &mut EncodedItem, turn: TurnItemMeta) {
    let meta = match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    };
    let Ok(value) = serde_json::to_value(turn) else {
        return;
    };
    let ns = meta
        .get_or_insert_with(|| serde_json::json!({ MAINFRAME_META_NAMESPACE: {} }))
        .as_object_mut()
        .and_then(|outer| {
            outer
                .entry(MAINFRAME_META_NAMESPACE)
                .or_insert_with(|| serde_json::json!({}))
                .as_object_mut()
        });
    if let Some(ns) = ns {
        ns.insert("turn".into(), value);
    }
}
