//! Per-chat revision log: a pure, in-memory record of which [`EncodedItem`]s a
//! chat's `RevisionCursor` boundary has already covered, so `session/resume`
//! can send exactly what changed since a reconnecting client's last cursor
//! instead of replaying item cursors (which only ever resume strictly after the
//! named item and so miss a later edit to an earlier one).
//!
//! `mainframe-server`'s hub owns one log per chat (an `Arc<Mutex<Self>>` in a
//! bounded registry) and calls [`RevisionLog::record_delta`] on every display
//! revision, whether or not a connection is attached — revision accounting
//! must not depend on connection presence, or an unobserved change could
//! silently disappear from a later resume. `session/resume` calls
//! [`RevisionLog::plan`] under that same lock, after its own snapshot read.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Arc;
use std::sync::atomic::AtomicUsize;

use mainframe_types::acp::extensions::RevisionCursor;
use mainframe_types::acp::update::SessionUpdate;

use crate::encoder::EncodedItem;
use crate::session_state::updates::{clear_update, create_update};

/// Bound on retained tombstones (vanished messages/thoughts) per chat. Past
/// this, the oldest tombstone is evicted and [`RevisionLog::floor`] rises
/// past its revision — a cursor that old can no longer be served
/// incrementally and [`RevisionLog::plan`] falls back to a full replay.
const MAX_TOMBSTONES: usize = 256;

/// What [`RevisionLog::record_delta`] did with one display revision.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecordOutcome {
    /// Nothing differed from the log's last-known state; the revision
    /// counter did not move.
    Unchanged,
    /// At least one item changed, was created, or vanished; this is the new
    /// current revision.
    Recorded(u64),
    /// A tool call vanished from the snapshot. Live diffs never clear a
    /// vanished tool call ([`crate::session_state::SessionState::diff`]), so
    /// this log has no way to express the removal as a revisioned change —
    /// the caller must rotate the chat onto a fresh epoch instead of
    /// recording.
    ToolCallVanished,
}

/// What [`RevisionLog::plan`] decided a resume should do.
#[derive(Debug, Clone, PartialEq)]
pub enum ReplayPlan {
    /// The cursor cannot be served incrementally — unknown epoch, evicted
    /// tombstone range, a revision ahead of the log, or a log tool call the
    /// snapshot no longer has. The caller falls back to a full item-cursor
    /// replay and reports `fullReplay: true`.
    Full,
    /// Exactly the updates needed to converge a client holding `cursor`'s
    /// state to the current snapshot: clears for anything gone, creates for
    /// anything new, changed, or newer than the cursor.
    Incremental(Vec<SessionUpdate>),
}

/// One chat's revision history. `epoch` identifies the log generation — a
/// daemon restart, a transcript clear, a resync, a finished compaction, or a
/// tool-call vanish (which this log cannot express as a revisioned change)
/// all rotate it by replacing the log with a fresh one, which invalidates
/// every cursor issued against the old epoch outright rather than trying to
/// reinterpret an old revision against reconstructed state.
pub struct RevisionLog {
    epoch: String,
    structure_revision: u64,
    revision: u64,
    seeded: bool,
    items: HashMap<String, (u64, EncodedItem)>,
    /// Encoded bytes of `items`, readable without this log's lock.
    held_bytes: Arc<AtomicUsize>,
    tombstones: VecDeque<(u64, EncodedItem, Option<usize>)>,
    /// The highest revision evicted from `tombstones`. A cursor at or below
    /// this floor cannot be served incrementally — its retained tombstone
    /// range is gone.
    floor: u64,
    /// Per-ordinal item ids — the same container index
    /// `session_state/containers.rs` keeps, so `record_delta` can find an
    /// affected or removed ordinal's old ids without scanning every item.
    containers: crate::container_index::ContainerIndex,
    /// Cumulative count of items `record_delta` has compared against their
    /// previous value — the deterministic gate an incremental delta must not
    /// grow past the affected containers' item count.
    items_compared: u64,
}

impl RevisionLog {
    pub fn new(epoch: String) -> Self {
        Self {
            epoch,
            structure_revision: 0,
            revision: 0,
            seeded: false,
            items: HashMap::new(),
            held_bytes: Arc::default(),
            tombstones: VecDeque::new(),
            floor: 0,
            containers: crate::container_index::ContainerIndex::default(),
            items_compared: 0,
        }
    }

    pub fn items_compared(&self) -> u64 {
        self.items_compared
    }

    /// The replay boundary a `session/resume` reply or `_mainframe.dev/cursor`
    /// notification carries for this log's current state.
    pub fn boundary(&self) -> RevisionCursor {
        RevisionCursor {
            epoch: self.epoch.clone(),
            revision: self.revision,
        }
    }

    /// Decide how to serve a resume against `cursor`, given the fresh
    /// snapshot `session/resume` just read. See the module doc for the
    /// invariants this leans on (the resume-snapshot/display-emission lock
    /// race, and tool calls never clearing live).
    pub fn plan(&self, cursor: &RevisionCursor, snapshot_items: &[EncodedItem]) -> ReplayPlan {
        self.plan_scoped(cursor, snapshot_items, None)
    }

    pub(crate) fn container_position(&self, id: &str) -> Option<usize> {
        self.containers.position(id)
    }

    /// A live count of the encoded bytes this log holds, for a budget over several logs.
    pub fn held_bytes(&self) -> Arc<AtomicUsize> {
        Arc::clone(&self.held_bytes)
    }

    pub fn is_seeded(&self) -> bool {
        self.seeded
    }

    pub(crate) fn plan_window(
        &self,
        cursor: &RevisionCursor,
        items: &[EncodedItem],
        floor: usize,
        floor_id: &str,
    ) -> ReplayPlan {
        if cursor.revision < self.structure_revision
            || self.containers.position(floor_id) != Some(floor)
        {
            return ReplayPlan::Full;
        }
        self.plan_scoped(cursor, items, Some((floor, floor_id)))
    }

    fn plan_scoped(
        &self,
        cursor: &RevisionCursor,
        snapshot_items: &[EncodedItem],
        floor: Option<(usize, &str)>,
    ) -> ReplayPlan {
        if cursor.epoch != self.epoch
            || cursor.revision < self.floor
            || cursor.revision > self.revision
        {
            return ReplayPlan::Full;
        }
        let snapshot_ids: HashSet<&str> = snapshot_items.iter().map(EncodedItem::id).collect();
        let ids = floor.map(|(floor, id)| self.containers.ids_after(floor, id));
        let held =
            |id: &str| ids.as_ref().is_none_or(|ids| ids.contains(id)) || snapshot_ids.contains(id);
        let missing_tool_call = self.items.values().any(|(_, item)| {
            held(item.id())
                && matches!(item, EncodedItem::ToolCall { .. })
                && !snapshot_ids.contains(item.id())
        });
        if missing_tool_call {
            return ReplayPlan::Full;
        }

        let mut updates = Vec::new();
        let mut cleared_ids: Vec<&String> = self
            .items
            .keys()
            .filter(|id| held(id) && !snapshot_ids.contains(id.as_str()))
            .collect();
        cleared_ids.sort();
        for id in cleared_ids {
            let (_, item) = &self.items[id];
            updates.extend(clear_update(item));
        }
        for (rev, item, position) in &self.tombstones {
            let in_range = floor.is_none_or(|(floor, _)| position.is_some_and(|pos| pos >= floor));
            if in_range && *rev > cursor.revision && !snapshot_ids.contains(item.id()) {
                updates.extend(clear_update(item));
            }
        }
        for item in snapshot_items {
            let needs_create = match self.items.get(item.id()) {
                None => true,
                Some((rev, log_item)) => *rev > cursor.revision || log_item != item,
            };
            if needs_create {
                updates.push(create_update(item));
            }
        }
        ReplayPlan::Incremental(updates)
    }

    fn push_tombstone(&mut self, rev: u64, item: EncodedItem) {
        let position = self.containers.position(item.id());
        self.tombstones.push_back((rev, item, position));
        if self.tombstones.len() > MAX_TOMBSTONES
            && let Some((evicted_rev, _, _)) = self.tombstones.pop_front()
        {
            self.floor = self.floor.max(evicted_rev);
        }
    }
}

mod delta;

#[cfg(test)]
#[path = "revision_log_tests.rs"]
mod tests;
