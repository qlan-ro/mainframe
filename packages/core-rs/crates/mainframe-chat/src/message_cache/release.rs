//! Idle display release: a chat nobody is viewing gives up its projection (the
//! display state derived from its raw history) while the raw history stays.
//! Nothing is read back from a transcript: the next projection call rebuilds
//! the slot from the raw list and emits a `Full` delta, and appends meanwhile
//! go to the raw list as usual.
//!
//! The release leaves the history generation alone (`mark_mutated`): the raw
//! history did not change, so persisted tails and validations stay current.
//!
//! Every use of the chat moves its activity token
//! (`ChatLifecycleManager::touch`), and every viewer touches it before it
//! attaches. The release reads the token before its checks, then under this
//! cache's lock clears nothing when the token moved or a viewer is attached.
//!
//! The facade keeps the revision log of a chat a viewer attached to during the
//! release. If that viewer leaves before it rebuilds the projection, the chat
//! owes the facade another release notice ([`MessageCache::owes_log_release`]),
//! sent the next time the chat is idle and unviewed.

use super::*;

#[derive(Default)]
pub(crate) struct ReleaseState {
    /// The last token handed out. Tokens never repeat, so a chat torn down
    /// and loaded again cannot match a token read before.
    last_token: u64,
    /// Each chat's activity token (`MessageCache::activity`).
    activity: HashMap<String, u64>,
    /// The activity token at each chat's last release notice.
    notified: HashMap<String, u64>,
}

/// What [`MessageCache::release_display_if`] did.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum ReleaseOutcome {
    /// The projection was dropped; the facade should drop the revision log.
    Released,
    /// No projection, but the facade may still hold a revision log a viewer
    /// kept after the last release; it should drop it now.
    LogOnly,
    /// Nothing to do: the chat was used or viewed, or owes nothing.
    Kept,
}

impl MessageCache {
    /// Whether the chat has a projection to release.
    pub(crate) fn has_projection(&self, chat_id: &str) -> bool {
        self.projections.contains_key(chat_id)
    }

    /// Whether the chat has display state to release: its projection, or a
    /// release notice it owes the facade (see the module docs).
    pub(crate) fn holds_display(&self, chat_id: &str) -> bool {
        self.has_projection(chat_id) || self.owes_log_release(chat_id)
    }

    /// A projection-less chat used since its last release notice: a viewer
    /// may have kept its revision log and left without rebuilding it.
    pub(crate) fn owes_log_release(&self, chat_id: &str) -> bool {
        !self.has_projection(chat_id)
            && self
                .release
                .notified
                .get(chat_id)
                .is_some_and(|&token| token != self.activity(chat_id))
    }

    /// Release the chat's display state unless it was used since its activity
    /// token read `seen`, or `unviewed` (asked last, under this lock) says a
    /// viewer is attached.
    pub(crate) fn release_display_if(
        &mut self,
        chat_id: &str,
        seen: u64,
        unviewed: impl FnOnce() -> bool,
    ) -> ReleaseOutcome {
        if self.activity(chat_id) != seen {
            tracing::debug!(chat_id, "kept a display used during the release");
            return ReleaseOutcome::Kept;
        }
        if !self.holds_display(chat_id) {
            return ReleaseOutcome::Kept;
        }
        if !unviewed() {
            tracing::debug!(chat_id, "kept a display a viewer attached to");
            return ReleaseOutcome::Kept;
        }
        self.release.notified.insert(chat_id.to_owned(), seen);
        if self.projections.remove(chat_id).is_some() {
            ReleaseOutcome::Released
        } else {
            ReleaseOutcome::LogOnly
        }
    }

    /// Moves with every use of the chat; 0 before its first use.
    pub(crate) fn activity(&self, chat_id: &str) -> u64 {
        self.release.activity.get(chat_id).copied().unwrap_or(0)
    }

    pub(crate) fn note_activity(&mut self, chat_id: &str) {
        self.release.last_token += 1;
        let token = self.release.last_token;
        self.release.activity.insert(chat_id.to_owned(), token);
    }

    /// Chat teardown: forget the chat's release bookkeeping.
    pub(crate) fn forget_release_state(&mut self, chat_id: &str) {
        self.release.activity.remove(chat_id);
        self.release.notified.remove(chat_id);
    }
}

#[cfg(test)]
#[path = "release_tests.rs"]
mod tests;
