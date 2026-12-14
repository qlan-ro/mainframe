//! Standard context compaction frames. A transcript marker (a message item the
//! encoder flags `isCompacted`, or an idle marker) goes out as one completed
//! `compaction_update`; a compaction still running, or one that ended without a
//! marker, is a live frame the hub sends from its own state.

use mainframe_types::acp::extensions::{ITEM_CREATED_META_KEY, MAINFRAME_META_NAMESPACE};
use mainframe_types::acp::update::{CompactionStatus, CompactionUpdate, SessionUpdate};
use serde_json::{Value, json};

use crate::encoder::EncodedItem;
use crate::stream::merge_namespace;

/// The compaction a transcript item marks, by its ID, or `None` for any other
/// item. Only a marker-only item is the compaction: a flag riding text or
/// another marker (which no display container produces) stays a message.
pub fn marker_id(item: &EncodedItem) -> Option<&str> {
    let EncodedItem::Message {
        id, meta, content, ..
    } = item
    else {
        return None;
    };
    let ns = meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?;
    let marked = ns.get("isCompacted") == Some(&Value::Bool(true))
        || ns.get("compaction").is_some_and(Value::is_object);
    let alone = content.is_empty()
        && ["skillLoaded", "providerSwitch", "errorText"]
            .iter()
            .all(|key| ns.get(*key).is_none());
    (marked && alone).then_some(id.as_str())
}

/// The entity's `_meta`: the item meta without the flag the entity type now states.
fn wire_meta(item: &EncodedItem) -> Option<Value> {
    let EncodedItem::Message { meta, .. } = item else {
        return None;
    };
    let mut meta = meta.clone()?;
    if let Some(Value::Object(ns)) = meta.get_mut(MAINFRAME_META_NAMESPACE) {
        ns.remove("isCompacted");
    }
    Some(meta)
}

/// A marker's complete first state: completed, with its creation marker.
pub(crate) fn marker_created(id: &str, item: &EncodedItem) -> SessionUpdate {
    let meta = merge_namespace(wire_meta(item), json!({ ITEM_CREATED_META_KEY: true }));
    SessionUpdate::CompactionUpdate(CompactionUpdate {
        compaction_id: id.to_string(),
        status: Some(Some(CompactionStatus::Completed)),
        meta: Some(Some(meta)),
        ..CompactionUpdate::default()
    })
}

/// A changed marker's `_meta` patch, or nothing when only the flag moved.
pub(crate) fn marker_revised(
    id: &str,
    prev: &EncodedItem,
    new: &EncodedItem,
    patch: impl Fn(&Option<Value>, &Option<Value>) -> Option<Option<Value>>,
) -> Option<SessionUpdate> {
    let meta = patch(&wire_meta(prev), &wire_meta(new))?;
    Some(SessionUpdate::CompactionUpdate(CompactionUpdate {
        compaction_id: id.to_string(),
        meta: Some(meta),
        ..CompactionUpdate::default()
    }))
}

/// A live compaction's whole state, which is only its status: stamped as a
/// creation so a client that never held it may still take it.
pub fn live_update(id: &str, status: CompactionStatus) -> SessionUpdate {
    SessionUpdate::CompactionUpdate(CompactionUpdate {
        compaction_id: id.to_string(),
        status: Some(Some(status)),
        meta: Some(Some(
            json!({ MAINFRAME_META_NAMESPACE: { ITEM_CREATED_META_KEY: true } }),
        )),
        ..CompactionUpdate::default()
    })
}

#[cfg(test)]
#[path = "compaction_tests.rs"]
mod tests;
