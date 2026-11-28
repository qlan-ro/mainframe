//! Bounded recovery for a queued prompt the provider holds.
//!
//! A hold ends when the adapter reports its work settled. If a completion
//! event never arrives (a missing `idle`, a task or child whose end is never
//! reported), nothing would wake the queue, and Stop cannot always clear it
//! (Codex Stop interrupts only the parent turn). So a hold is re-evaluated
//! every [`HOLD_RECHECK`], which covers a lost wake, and once it has lasted
//! [`HOLD_SURFACE_AFTER`] the queue shows it as paused with [`HELD_REASON`].
//! That reuses the queue's Resume control, which sends the head now even
//! though the provider still reports work. The prompt stays queued
//! throughout, and the surfaced state clears by itself when the work settles.
//! Holds live in memory only: a new provider process starts quiet.
use super::*;
use std::time::Duration;

const HOLD_RECHECK: Duration = Duration::from_secs(10);
const HOLD_SURFACE_AFTER: Duration = Duration::from_secs(30);
/// Shown as the queue's pause reason once a hold outlasts the bound.
pub(crate) const HELD_REASON: &str = "Waiting for background agents";

#[derive(Debug)]
pub(crate) struct QueueHold {
    uuid: String,
    since: tokio::time::Instant,
    surfaced: bool,
    /// The user chose to send this prompt now (Resume).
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

    /// Whether the user released `uuid` regardless of provider quiescence.
    pub(crate) fn release_forced(&self, chat_id: &str, uuid: &str) -> bool {
        self.queue_holds
            .get(chat_id)
            .is_some_and(|hold| hold.forced && hold.uuid == uuid)
    }
}

impl ChatManager {
    /// The provider holds `uuid`: start the hold and its recheck timer, or
    /// surface it once it outlasted the bound.
    pub(super) fn note_hold(&self, chat_id: &str, uuid: &str) {
        use dashmap::mapref::entry::Entry;
        let now = tokio::time::Instant::now();
        let surfaced = match self.shared.queue_holds.entry(chat_id.to_owned()) {
            Entry::Occupied(mut entry) if entry.get().uuid == uuid => {
                let hold = entry.get_mut();
                let due = !hold.surfaced && now.duration_since(hold.since) >= HOLD_SURFACE_AFTER;
                hold.surfaced |= due;
                due
            }
            entry => {
                let hold = QueueHold {
                    uuid: uuid.to_owned(),
                    since: now,
                    surfaced: false,
                    forced: false,
                };
                match entry {
                    Entry::Occupied(mut entry) => drop(entry.insert(hold)),
                    Entry::Vacant(entry) => drop(entry.insert(hold)),
                }
                self.arm_hold_recheck(chat_id, uuid);
                false
            }
        };
        if surfaced {
            info!(chat_id, uuid, "queued message hold surfaced");
            self.notify_queue_changed(chat_id);
        }
    }

    /// The provider is quiet for the head: its hold, if any, is over.
    pub(super) fn end_hold(&self, chat_id: &str) {
        let removed = self
            .shared
            .queue_holds
            .remove_if(chat_id, |_, hold| !hold.forced);
        if removed.is_some_and(|(_, hold)| hold.surfaced) {
            self.notify_queue_changed(chat_id);
        }
    }

    /// Resume: send `uuid` now even while the provider reports work.
    pub(super) fn force_release(&self, chat_id: &str, uuid: &str) {
        let hold = QueueHold {
            uuid: uuid.to_owned(),
            since: tokio::time::Instant::now(),
            surfaced: false,
            forced: true,
        };
        let previous = self.shared.queue_holds.insert(chat_id.to_owned(), hold);
        if previous.is_none_or(|previous| previous.uuid != uuid) {
            // Its loop also drops the release once the prompt left the queue.
            self.arm_hold_recheck(chat_id, uuid);
        }
        info!(chat_id, uuid, "queued message released by user");
    }

    /// Re-runs the drain while `uuid` is held at the head of the queue.
    fn arm_hold_recheck(&self, chat_id: &str, uuid: &str) {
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
                let held = |hold: &QueueHold| hold.uuid == uuid;
                if !manager
                    .shared
                    .queue_holds
                    .get(&chat_id)
                    .is_some_and(|h| held(&h))
                {
                    return;
                }
                let at_head = manager
                    .shared
                    .deps
                    .idle_queue_list(&chat_id)
                    .ok()
                    .and_then(|queue| queue.into_iter().next())
                    .is_some_and(|head| head.uuid == uuid);
                if !at_head {
                    let removed = manager
                        .shared
                        .queue_holds
                        .remove_if(&chat_id, |_, h| held(h));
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
