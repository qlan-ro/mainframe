//! Idle display release: a chat nobody is viewing gives up its projection (the
//! display state derived from its raw history) while the raw history stays.
//! Nothing is read back from a transcript: the next projection call rebuilds
//! the slot from the raw list and emits a `Full` delta, and appends meanwhile
//! go to the raw list as usual.
//!
//! The release leaves the history generation alone (`mark_mutated`): the raw
//! history did not change, so persisted tails and validations stay current.
//!
//! Every use of the chat advances its activity generation
//! (`ChatLifecycleManager::touch`). The release reads it before its checks and
//! clears nothing when it moved, all under this cache's lock.

use super::*;

#[derive(Default)]
pub(crate) struct ReleaseState {
    /// Per-chat activity generations (`MessageCache::activity`).
    activity: HashMap<String, u64>,
}

impl MessageCache {
    /// Whether the chat has a projection to release.
    pub(crate) fn has_projection(&self, chat_id: &str) -> bool {
        self.projections.contains_key(chat_id)
    }

    /// Drop the chat's projection unless the chat was used since its activity
    /// generation read `seen`. True when a projection was dropped.
    pub(crate) fn release_projection_if_unused(&mut self, chat_id: &str, seen: u64) -> bool {
        if self.activity(chat_id) != seen {
            tracing::debug!(chat_id, "kept a display used during the release");
            return false;
        }
        self.projections.remove(chat_id).is_some()
    }

    /// Advances with every use of the chat (`ChatLifecycleManager::touch`).
    pub(crate) fn activity(&self, chat_id: &str) -> u64 {
        self.release.activity.get(chat_id).copied().unwrap_or(0)
    }

    pub(crate) fn note_activity(&mut self, chat_id: &str) {
        *self.release.activity.entry(chat_id.to_owned()).or_default() += 1;
    }
}

#[cfg(test)]
#[path = "release_tests.rs"]
mod tests;
