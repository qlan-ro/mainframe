//! Bounded recovery for a queued prompt the provider holds.
//!
//! A hold ends when the adapter reports its work settled, or when the chat's
//! running turn ends. If a completion event never arrives (a missing `idle`,
//! a task or child whose end is never reported, a parent turn whose
//! completion is lost), nothing would wake the queue, and Stop cannot always
//! clear it (Codex Stop interrupts only the parent turn). So a hold is
//! re-evaluated every [`HOLD_RECHECK`], which covers a lost wake, and once the
//! provider has reported work (or, behind a running turn, no work at all) for
//! [`HOLD_SURFACE_AFTER`], the queue shows it as paused with [`HELD_REASON`].
//! That row offers Send now, which sends the head even though the provider may
//! still be working; an ordinary Resume stays gated. The prompt stays queued
//! throughout, and the surfaced state clears by itself when the work settles.
//! Holds live in memory only: a new provider process starts quiet.
use super::*;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

const HOLD_RECHECK: Duration = Duration::from_secs(10);
const HOLD_SURFACE_AFTER: Duration = Duration::from_secs(30);
/// Shown as the queue's pause reason once a hold outlasts the bound.
pub(crate) const HELD_REASON: &str = "Waiting for background agents";

/// Tells one hold's recheck loop from a later hold of the same head.
static HOLD_GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug)]
pub(crate) struct QueueHold {
    uuid: String,
    generation: u64,
    /// Since when the hold may surface. `None` while the chat's running turn
    /// holds the head and the provider reports that turn as work: a long turn
    /// is not a stuck one.
    surfaceable_since: Option<tokio::time::Instant>,
    surfaced: bool,
    /// The user chose to send this prompt now (Send now).
    forced: bool,
}

impl ChatShared {
    /// [`HELD_REASON`] once the chat's hold is surfaced.
    pub(crate) fn surfaced_hold(&self, chat_id: &str) -> Option<String> {
        self.queue_holds
            .get(chat_id)
            .filter(|hold| hold.surfaced && !hold.forced)
            .map(|_| HELD_REASON.to_owned())
    }

    /// Whether the surfaced hold is about `uuid`.
    pub(crate) fn surfaced_hold_for(&self, chat_id: &str, uuid: &str) -> bool {
        self.queue_holds
            .get(chat_id)
            .is_some_and(|hold| hold.surfaced && !hold.forced && hold.uuid == uuid)
    }

    /// Drops a Send now release, if any; its prompt waits for quiescence
    /// again.
    pub(crate) fn drop_forced_release(&self, chat_id: &str) {
        if self
            .queue_holds
            .remove_if(chat_id, |_, hold| hold.forced)
            .is_some()
        {
            tracing::info!(chat_id, "queued message release dropped by pause");
        }
    }

    /// Whether the user released `uuid` regardless of provider quiescence.
    pub(crate) fn release_forced(&self, chat_id: &str, uuid: &str) -> bool {
        self.queue_holds
            .get(chat_id)
            .is_some_and(|hold| hold.forced && hold.uuid == uuid)
    }
}

impl ChatManager {
    /// The provider holds `uuid`: start the hold and its recheck timer, or
    /// surface it once it has been `surfaceable` for the bound.
    pub(super) fn note_hold(&self, chat_id: &str, uuid: &str, surfaceable: bool) {
        use dashmap::mapref::entry::Entry;
        let now = tokio::time::Instant::now();
        let changed = match self.shared.queue_holds.entry(chat_id.to_owned()) {
            Entry::Occupied(mut entry) if entry.get().uuid == uuid => {
                let hold = entry.get_mut();
                if surfaceable {
                    let since = *hold.surfaceable_since.get_or_insert(now);
                    let due = !hold.surfaced && now.duration_since(since) >= HOLD_SURFACE_AFTER;
                    hold.surfaced |= due;
                    due
                } else {
                    hold.surfaceable_since = None;
                    std::mem::take(&mut hold.surfaced)
                }
            }
            entry => {
                let hold = QueueHold {
                    uuid: uuid.to_owned(),
                    generation: HOLD_GENERATION.fetch_add(1, Ordering::Relaxed),
                    surfaceable_since: surfaceable.then_some(now),
                    surfaced: false,
                    forced: false,
                };
                let generation = hold.generation;
                // Replacing another head's surfaced hold changes the row.
                let replaced_surfaced = match entry {
                    Entry::Occupied(mut entry) => entry.insert(hold).surfaced,
                    Entry::Vacant(entry) => {
                        entry.insert(hold);
                        false
                    }
                };
                self.arm_hold_recheck(chat_id, uuid, generation);
                replaced_surfaced
            }
        };
        if changed {
            info!(chat_id, uuid, surfaceable, "queued message hold changed");
            self.notify_queue_changed(chat_id);
        }
    }

    /// The provider is quiet for the head `uuid`: its hold, if any, is over.
    /// A release the user forced stays until its own prompt leaves the queue.
    pub(super) fn end_hold(&self, chat_id: &str, uuid: &str) {
        let removed = self
            .shared
            .queue_holds
            .remove_if(chat_id, |_, hold| !hold.forced || hold.uuid != uuid);
        if removed.is_some_and(|(_, hold)| hold.surfaced) {
            self.notify_queue_changed(chat_id);
        }
    }

    /// Send now: send `uuid` even while the provider reports work.
    pub(super) fn force_release(&self, chat_id: &str, uuid: &str) {
        use dashmap::mapref::entry::Entry;
        match self.shared.queue_holds.entry(chat_id.to_owned()) {
            Entry::Occupied(mut entry) if entry.get().uuid == uuid => entry.get_mut().forced = true,
            entry => {
                let hold = QueueHold {
                    uuid: uuid.to_owned(),
                    generation: HOLD_GENERATION.fetch_add(1, Ordering::Relaxed),
                    surfaceable_since: None,
                    surfaced: false,
                    forced: true,
                };
                let generation = hold.generation;
                match entry {
                    Entry::Occupied(mut entry) => drop(entry.insert(hold)),
                    Entry::Vacant(entry) => drop(entry.insert(hold)),
                }
                // Its loop also drops the release once the prompt left the queue.
                self.arm_hold_recheck(chat_id, uuid, generation);
            }
        }
        info!(chat_id, uuid, "queued message released by user");
    }

    /// Re-runs the drain while this hold (`generation`) is in place and its
    /// prompt is the head of the queue. A later hold of the same head has its
    /// own generation, so loops never stack.
    fn arm_hold_recheck(&self, chat_id: &str, uuid: &str, generation: u64) {
        let Some(manager) = self.shared.manager.get().cloned() else {
            return;
        };
        let (chat_id, uuid) = (chat_id.to_owned(), uuid.to_owned());
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(HOLD_RECHECK).await;
                let Some(manager) = manager.upgrade() else {
                    return;
                };
                let current = |hold: &QueueHold| hold.generation == generation;
                let holds = &manager.shared.queue_holds;
                if !holds.get(&chat_id).is_some_and(|hold| current(&hold)) {
                    return;
                }
                #[cfg(test)]
                manager.shared.hold_rechecks.fetch_add(1, Ordering::SeqCst);
                let queue = match manager.shared.deps.idle_queue_list(&chat_id) {
                    Ok(queue) => queue,
                    Err(error) => {
                        tracing::warn!(chat_id, error = %error, "failed to read held queue");
                        continue;
                    }
                };
                let head = queue
                    .iter()
                    .filter(|input| manager.shared.participates_in_dispatch(&chat_id, input))
                    .min_by_key(|input| !input.steered);
                let at_head = head.is_some_and(|head| head.uuid == uuid);
                if !at_head {
                    let removed = holds.remove_if(&chat_id, |_, hold| current(hold));
                    if removed.is_some_and(|(_, hold)| hold.surfaced) {
                        manager.notify_queue_changed(&chat_id);
                    }
                    return;
                }
                manager.shared.schedule_maintenance_drain(&chat_id);
            }
        });
    }
}

#[cfg(test)]
#[path = "maintenance_queue_hold_tests.rs"]
mod tests;
