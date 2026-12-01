//! A sub-agent card's preview (#467, decision 2): the card plus its last
//! [`SUBAGENT_PREVIEW_STEPS`] steps, the same live and reopened. Turn rows
//! carry the preview; the item path keeps every step, which today's clients
//! draw a running agent's steps and its Agent tab from.
//!
//! The trim runs after the container is encoded, so every kept item keeps the
//! id the full encoding gives it: a client that holds both a preview and the
//! full steps never sees one id with two contents.

use std::collections::{HashMap, HashSet};

use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use serde_json::Value;

use super::EncodedItem;

/// Steps a sub-agent card carries on the main transcript.
pub const SUBAGENT_PREVIEW_STEPS: usize = 3;

fn meta(item: &EncodedItem) -> Option<&Value> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta.as_ref()?.get(MAINFRAME_META_NAMESPACE),
    }
}

fn meta_mut(item: &mut EncodedItem) -> Option<&mut serde_json::Map<String, Value>> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta
            .as_mut()?
            .get_mut(MAINFRAME_META_NAMESPACE)?
            .as_object_mut(),
    }
}

fn parent(item: &EncodedItem) -> Option<&str> {
    meta(item)?.get("parentToolCallId")?.as_str()
}

fn is_card(item: &EncodedItem) -> bool {
    meta(item).and_then(|m| m.get("subagent")) == Some(&Value::Bool(true))
}

/// Whether `items` hold a sub-agent card: only those can need a cut.
pub fn has_subagent_card(items: &[EncodedItem]) -> bool {
    items.iter().any(is_card)
}

/// Keep each card's last direct steps, and their own descendants by the same
/// rule; drop the rest. Marks a card that held more with
/// `subagentEarlierSteps`.
pub fn trim_subagent_steps(items: &mut Vec<EncodedItem>) {
    if !items.iter().any(is_card) {
        return;
    }
    let mut children: HashMap<&str, Vec<usize>> = HashMap::new();
    for (index, item) in items.iter().enumerate() {
        if let Some(parent) = parent(item) {
            children.entry(parent).or_default().push(index);
        }
    }
    let mut kept_children: HashSet<usize> = HashSet::new();
    let mut earlier: HashSet<String> = HashSet::new();
    for (parent, list) in &children {
        let skip = list.len().saturating_sub(SUBAGENT_PREVIEW_STEPS);
        if skip > 0 {
            earlier.insert((*parent).to_string());
        }
        kept_children.extend(&list[skip..]);
    }
    let here: HashSet<&str> = items.iter().map(EncodedItem::id).collect();
    let mut kept_ids: HashSet<String> = HashSet::new();
    let mut keep = vec![false; items.len()];
    for (index, item) in items.iter().enumerate() {
        keep[index] = match parent(item) {
            // A step whose card lives in another container is that card's
            // business; this container keeps it.
            Some(parent) if here.contains(parent) => {
                kept_children.contains(&index) && kept_ids.contains(parent)
            }
            _ => true,
        };
        if keep[index] {
            kept_ids.insert(item.id().to_string());
        }
    }
    let mut index = 0;
    items.retain(|_| {
        let kept = keep[index];
        index += 1;
        kept
    });
    for item in items.iter_mut() {
        if earlier.contains(item.id())
            && let Some(ns) = meta_mut(item)
        {
            ns.insert("subagentEarlierSteps".into(), Value::Bool(true));
        }
    }
}

#[cfg(test)]
#[path = "subagent_preview_tests.rs"]
mod tests;
