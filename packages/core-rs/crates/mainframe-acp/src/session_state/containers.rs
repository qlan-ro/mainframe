//! The container-delta half of [`SessionState`]: `seed_containers` and `apply`
//! let a hub that encodes only changed containers
//! (`encoder::encode_containers`) update the diff state without re-comparing
//! settled ones. `apply`'s output equals `diff` on the flattened snapshots,
//! minus the no-op entries an untouched container would have produced anyway —
//! `diff` never emits anything for an unchanged item, so excluding it from
//! comparison changes nothing about the result, only the work done to reach it.

use std::collections::HashSet;

use mainframe_types::acp::update::SessionUpdate;

use super::{SessionState, revise_update};
use crate::encoder::EncodedItem;
use crate::encoder::delta::EncodedDelta;

impl SessionState {
    pub(crate) fn holds_item(&self, id: &str) -> bool {
        self.items.contains_key(id)
    }

    pub(crate) fn container_position(&self, id: &str) -> Option<usize> {
        self.containers.position(id)
    }

    pub(crate) fn item_offset(&self, id: &str) -> Option<(usize, usize)> {
        self.containers.offset(id)
    }

    /// Forgets the items of every container before `pos`: a floor moved above them, and a page
    /// that later brings them back must replace them, not find them already held.
    pub(crate) fn forget_before(&mut self, pos: usize) {
        for id in self.containers.forget_before(pos) {
            self.items.remove(&id);
        }
    }

    pub(crate) fn prepend_containers(
        &mut self,
        start: usize,
        containers: &[Vec<EncodedItem>],
        previews: HashSet<String>,
    ) {
        self.previews.extend(previews);
        let containers = self.shape_containers(containers);
        for item in containers.iter().flatten() {
            if !self.items.contains_key(item.id()) {
                self.items
                    .insert(item.id().to_string(), self.previewed(item).into_owned());
            }
        }
        self.containers.prepend(start, &containers);
    }

    /// Mark `containers` as the known baseline with no updates emitted —
    /// the resume-replay seed path (mirrors [`crate::revision_log::RevisionLog::seed_containers`]).
    /// Only takes effect the first time, while the state is unseeded.
    pub fn seed_containers(&mut self, containers: &[Vec<EncodedItem>]) {
        if self.seeded {
            return;
        }
        self.seeded = true;
        let containers = self.shape_containers(containers);
        for items in containers.iter() {
            for item in items {
                self.items
                    .insert(item.id().to_string(), self.previewed(item).into_owned());
            }
        }
        self.containers.seed(&containers);
    }

    /// Moves the container index onto `containers`, a later encoding of the whole transcript, as
    /// this state would hold it (`ContainerIndex::rebase`). Held items and previews stay as they
    /// are; only their ordinals move. None, with nothing changed, when the held ids do not map.
    pub(crate) fn rebase(
        &mut self,
        containers: &[Vec<EncodedItem>],
        changed: impl Fn(usize) -> bool,
    ) -> Option<isize> {
        let containers = self.shape_containers(containers);
        self.containers.rebase(&containers, changed)
    }

    /// Re-stamps the items this state holds whose turn stamp differs in
    /// `containers` (a later encoding of the same transcript), leaving the
    /// rest of each item as held: a first window built from a partial list
    /// links only what it could see, and the full encoding links the rest.
    /// Items it does not hold (outside the window, or steps a card cut) are
    /// skipped, and nothing else is compared.
    pub(crate) fn restamp_held(&mut self, containers: &[Vec<EncodedItem>]) -> Vec<SessionUpdate> {
        let mut updates = Vec::new();
        for item in containers.iter().flatten() {
            let Some(held) = self.items.get(item.id()) else {
                continue;
            };
            let Some(new) = crate::encoder::turns::restamped(held, item) else {
                continue;
            };
            updates.extend(revise_update(held, &new));
            self.items.insert(item.id().to_string(), new);
        }
        updates
    }

    /// Apply one container delta, returning the same `session/update`
    /// payloads `diff` would have produced on the flattened result.
    ///
    /// `full` is called only when this state is unseeded and `delta` is
    /// incremental — the fresh-`attach` path, where the hub has no prior
    /// state to delta against yet but still only computed an incremental
    /// delta for this revision. Reproduces "a session's first revision
    /// creates every item" exactly.
    pub fn apply(
        &mut self,
        delta: &EncodedDelta,
        full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
    ) -> Vec<SessionUpdate> {
        let built;
        let delta = if delta.full || self.seeded {
            delta
        } else {
            built = EncodedDelta::full(full());
            &built
        };
        let delta = self.shape_delta(delta);
        let old_ids = self.containers.old_ids_for(&delta);
        let updates = self.converge(old_ids, delta.items());
        self.containers.update(&delta);
        updates
    }
}

#[cfg(test)]
#[path = "containers_tests.rs"]
mod tests;
