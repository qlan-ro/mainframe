//! Per-session diff engine: consecutive [`crate::encoder::EncodedItem`]
//! snapshots diff into chunk appends (tail-block text growth and appended
//! blocks) and `tool_call_update`-style patches (omit/null/value/append) —
//! never a full resend of an item's accumulated content after its first frame.
//! One [`SessionState`] per attached facade session; `throttle.rs` coalesces
//! its output before it reaches the wire.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use mainframe_types::acp::content::{ContentBlock, ContentChunk};
use mainframe_types::acp::update::{MessageUpsert, SessionUpdate};
use serde_json::Value;

use crate::encoder::{EncodedItem, ItemRole};
use crate::replay_previews::preview_item;

mod chunks;
mod containers;
mod meta_patch;
mod subagent_shape;
mod tool_patch;
pub(crate) mod updates;
use chunks::chunk_extension;
use meta_patch::meta_patch;
use tool_patch::tool_call_patch;
use updates::{clear_update, create_patch, create_update, message_variant, upsert_variant};

/// Per-item last-known state, so a diff against a fresh [`SessionState`] (a
/// just-attached or just-resumed session) always creates every item, which is
/// what a `session/resume` replay relies on.
///
/// `containers` and `seeded` are the container-delta half of this state: a
/// per-ordinal list of item ids, kept in sync by [`containers::apply`] so an
/// incremental [`crate::encoder::delta::EncodedDelta`] can find exactly which old
/// ids an affected or removed ordinal owned without scanning every item. `diff`
/// does not maintain this index — it is the resume-replay path, always starting
/// from a fresh, unseeded state.
///
/// `previews` is the set of tool-call ids this connection holds as result
/// previews: every incoming revision of one of them is trimmed the same way
/// before it is compared or stored, so a live full re-encode of a settled
/// container never "restores" a result the client only has a preview of. Empty
/// for a connection that did not opt in.
#[derive(Default)]
pub struct SessionState {
    items: HashMap<String, EncodedItem>,
    containers: crate::container_index::ContainerIndex,
    seeded: bool,
    items_compared: u64,
    previews: HashSet<String>,
    /// Cut sub-agent cards to their last steps (`subagent_shape.rs`).
    subagent_preview: bool,
}

impl SessionState {
    pub fn new() -> Self {
        Self::default()
    }

    /// The tool-call ids whose results this state keeps as previews — set
    /// once, from the resume that seeds the state, before any item lands.
    pub fn set_previews(&mut self, ids: HashSet<String>) {
        self.previews = ids;
    }

    /// `item` as this state stores it: trimmed when its id is previewed,
    /// borrowed as-is otherwise.
    fn previewed<'a>(&self, item: &'a EncodedItem) -> Cow<'a, EncodedItem> {
        if self.previews.contains(item.id()) {
            Cow::Owned(preview_item(item))
        } else {
            Cow::Borrowed(item)
        }
    }

    /// Cumulative count of items this state has compared against their previous
    /// value, across every `diff`/`apply` call — the deterministic gate an
    /// incremental `apply` must not grow past the affected containers' item
    /// count, no matter how much settled history sits outside them.
    pub fn items_compared(&self) -> u64 {
        self.items_compared
    }

    /// Diff a fresh encoder snapshot against the last one seen, returning the
    /// `session/update` payloads needed to converge a client from the old
    /// state to the new one. A message/thought item missing from the snapshot
    /// gets one content-clearing upsert and is forgotten — the
    /// partial-streaming overlay can vanish wholesale (an `api_error` retry
    /// or an interrupt aborts the in-flight block), and a client must not
    /// keep text the transcript never got. Tool calls are still left as-is:
    /// they are never overlay-created, and the flows that remove them
    /// (truncation, `/clear`) re-seed every attached session via resume.
    pub fn diff(&mut self, new_items: &[EncodedItem]) -> Vec<SessionUpdate> {
        let new_ids: HashSet<&str> = new_items.iter().map(EncodedItem::id).collect();
        let gone: Vec<String> = self
            .items
            .keys()
            .filter(|id| !new_ids.contains(id.as_str()))
            .cloned()
            .collect();
        let mut updates = self.clear_vanished(gone);
        for item in new_items {
            self.compare(item, &mut updates);
        }
        self.seeded = true;
        updates
    }

    /// Store `item`, pushing whatever frame converges the client from the
    /// stored version: a creation for a new id, nothing for an unchanged one,
    /// a revision otherwise.
    fn compare(&mut self, item: &EncodedItem, updates: &mut Vec<SessionUpdate>) {
        self.items_compared += 1;
        let item = self.previewed(item);
        match self.items.get(item.id()) {
            None => updates.push(create_update(&item)),
            Some(prev) if *prev == *item => {}
            Some(prev) => updates.extend(revise_update(prev, &item)),
        }
        self.items.insert(item.id().to_string(), item.into_owned());
    }

    /// Forget the message and thought items among `gone` and return their
    /// clearing upserts, in id order so multi-item clears are stable. Tool
    /// calls and compactions, which ACP cannot remove, stay held (see [`Self::diff`]).
    fn clear_vanished(&mut self, gone: impl IntoIterator<Item = String>) -> Vec<SessionUpdate> {
        let mut vanished: Vec<String> = gone
            .into_iter()
            .filter(|id| {
                self.items.get(id).is_none_or(|item| {
                    !matches!(item, EncodedItem::ToolCall { .. })
                        && crate::compaction::marker_id(item).is_none()
                })
            })
            .collect();
        vanished.sort();
        vanished
            .into_iter()
            .filter_map(|id| self.items.remove(&id))
            .map(|item| clear_update(&item))
            .collect()
    }
}

/// The invariant this function exists to guarantee: once an item has had its
/// first frame (`create_update`), no later frame for it carries its full
/// accumulated content again — a pure suffix growth is a chunk (the delta
/// only), and anything else is an explicit revision, never a repeat of what the
/// client already has.
fn revise_update(prev: &EncodedItem, new: &EncodedItem) -> Vec<SessionUpdate> {
    use crate::compaction::{marker_id, marker_revised};
    if let (Some(id), Some(_)) = (marker_id(prev), marker_id(new)) {
        return marker_revised(id, prev, new, meta_patch)
            .into_iter()
            .collect();
    }
    revise_item(prev, new)
}

fn revise_item(prev: &EncodedItem, new: &EncodedItem) -> Vec<SessionUpdate> {
    match (prev, new) {
        (
            EncodedItem::Message {
                id,
                role,
                content: prev_content,
                meta: prev_meta,
            },
            EncodedItem::Message {
                content: new_content,
                meta: new_meta,
                ..
            },
        ) => content_revision(
            id,
            *role,
            false,
            prev_content,
            new_content,
            prev_meta,
            new_meta,
        ),
        (
            EncodedItem::Thought {
                id,
                content: prev_content,
                meta: prev_meta,
            },
            EncodedItem::Thought {
                content: new_content,
                meta: new_meta,
                ..
            },
        ) => content_revision(
            id,
            ItemRole::Agent,
            true,
            prev_content,
            new_content,
            prev_meta,
            new_meta,
        ),
        (EncodedItem::ToolCall { .. }, EncodedItem::ToolCall { .. }) => {
            vec![tool_call_patch(prev, new)]
        }
        _ => replace_changed_kind(new),
    }
}

fn replace_changed_kind(item: &EncodedItem) -> Vec<SessionUpdate> {
    tracing::error!(item_id = item.id(), "ACP item kind changed");
    vec![create_update(item)]
}

fn content_revision(
    id: &str,
    role: ItemRole,
    is_thought: bool,
    prev: &[ContentBlock],
    new: &[ContentBlock],
    prev_meta: &Option<Value>,
    new_meta: &Option<Value>,
) -> Vec<SessionUpdate> {
    let upsert = upsert_variant(role, is_thought);
    let meta = meta_patch(prev_meta, new_meta);
    // `content` omitted: a metadata-only upsert, how turn cost and duration
    // land after the text, and how a changed item meta precedes its chunks.
    let meta_only = || {
        meta.clone().map(|meta| {
            upsert(MessageUpsert {
                message_id: id.to_string(),
                content: None,
                meta: Some(meta),
            })
        })
    };
    if prev == new {
        return meta_only().into_iter().collect();
    }
    if let Some(deltas) = chunk_extension(prev, new) {
        let variant = message_variant(role, is_thought);
        let chunks = deltas.into_iter().map(|block| {
            variant(ContentChunk {
                message_id: id.to_string(),
                meta: None,
                content: block,
            })
        });
        return meta_only().into_iter().chain(chunks).collect();
    }
    // Not a pure extension (shrank, or diverged mid-list — e.g. a retry
    // replacing content wholesale): a full revision, valid exactly once per
    // divergence, never a repeat of a value already sent.
    vec![upsert(MessageUpsert {
        message_id: id.to_string(),
        content: create_patch(Some(new.to_vec())),
        meta,
    })]
}

#[cfg(test)]
mod preview_tests;
#[cfg(test)]
mod reader_model;
#[cfg(test)]
mod reader_tests;
#[cfg(test)]
#[path = "session_state_tests.rs"]
mod tests;
#[cfg(test)]
mod vanish_tests;
