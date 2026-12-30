//! How [`RevisionLog`] learns of items: the resume seed, and each display
//! revision as a container delta.

use super::{RecordOutcome, RevisionLog};
use crate::encoder::EncodedItem;
use crate::encoder::delta::EncodedDelta;
use crate::turn_window::encoded_bytes;
use std::sync::atomic::Ordering;

impl RevisionLog {
    /// Mark `containers` as the baseline at the current revision, with no
    /// bump — only takes effect the first time, while the log is unseeded. A
    /// `session/resume` whose log has never recorded anything calls this with
    /// the resume snapshot, so later live revisions delta against what that
    /// reply actually sent.
    pub fn seed_containers(&mut self, containers: &[Vec<EncodedItem>]) {
        if self.seeded {
            return;
        }
        self.seeded = true;
        for item in containers.iter().flatten() {
            self.hold(item);
        }
        self.containers.seed(containers);
    }

    /// Record one display revision: one bump, only when an item changed,
    /// appeared, vanished or moved to another container. A changed or new item is stamped with the new
    /// revision; an unchanged one keeps its old one, so [`Self::plan`] can
    /// tell "not yet seen past the cursor" apart from "touched since". Only
    /// the changed containers' items are compared. `full` is called only when
    /// this log is unseeded and `delta` is incremental: the fresh-attach path,
    /// which still records the whole transcript.
    pub fn record_delta(
        &mut self,
        delta: &EncodedDelta,
        full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
    ) -> RecordOutcome {
        let built;
        let delta = if delta.full || self.seeded {
            delta
        } else {
            built = EncodedDelta::full(full());
            &built
        };
        let mut vanished = self.containers.old_ids_for(delta);
        for item in delta.items() {
            vanished.remove(item.id());
        }
        let is_tool_call = |id: &String| {
            let held = self.items.get(id);
            matches!(held, Some((_, EncodedItem::ToolCall { .. })))
        };
        if vanished.iter().any(is_tool_call) {
            return RecordOutcome::ToolCallVanished;
        }
        self.items_compared += delta.items().count() as u64;
        let changed: Vec<&EncodedItem> = delta
            .items()
            .filter(|item| !matches!(self.items.get(item.id()), Some((_, prev)) if prev == *item))
            .collect();
        let moved = self.containers.positions_changed(delta);
        let outcome = if vanished.is_empty() && changed.is_empty() && !moved {
            RecordOutcome::Unchanged
        } else {
            RecordOutcome::Recorded(self.advance(vanished, changed))
        };
        if moved {
            self.structure_revision = self.revision;
        }
        self.containers.update(delta);
        outcome
    }

    fn advance(
        &mut self,
        vanished: impl IntoIterator<Item = String>,
        changed: Vec<&EncodedItem>,
    ) -> u64 {
        self.revision += 1;
        self.seeded = true;
        for id in vanished {
            if let Some((_, item)) = self.items.remove(&id) {
                self.held_bytes
                    .fetch_sub(encoded_bytes(&item), Ordering::Relaxed);
                self.push_tombstone(self.revision, item);
            }
        }
        for item in changed {
            self.hold(item);
        }
        self.revision
    }

    fn hold(&mut self, item: &EncodedItem) {
        let entry = (self.revision, item.clone());
        let replaced = self.items.insert(item.id().to_string(), entry);
        self.held_bytes
            .fetch_add(encoded_bytes(item), Ordering::Relaxed);
        if let Some((_, old)) = replaced {
            self.held_bytes
                .fetch_sub(encoded_bytes(&old), Ordering::Relaxed);
        }
    }
}

/// Flat snapshots for tests that do not care how items are grouped: one
/// container per item.
#[cfg(test)]
impl RevisionLog {
    pub(crate) fn record(&mut self, items: &[EncodedItem]) -> RecordOutcome {
        self.record_delta(&EncodedDelta::one_each(items), Vec::new)
    }

    pub(crate) fn seed(&mut self, items: &[EncodedItem]) {
        self.seed_containers(&EncodedDelta::one_each(items).into_containers());
    }
}

#[cfg(test)]
#[path = "delta_tests.rs"]
mod tests;
