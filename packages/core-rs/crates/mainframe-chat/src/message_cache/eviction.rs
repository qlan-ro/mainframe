//! What bounds the cached histories no registry cell pins: their number, and
//! the bytes they hold together. A chat with a live cell (every chat on
//! screen) is never dropped here; the registry's own bound (idle offload, end,
//! archive, discard) covers those.

use std::sync::{Arc, Mutex};

use mainframe_types::chat::ChatMessage;
use mainframe_types::encoded_size::encoded_size;
use mainframe_types::sync::LockExt as _;

use super::{MessageCache, SharedHistory};

pub(super) const MAX_CHATS: usize = 50;
const MAX_UNPINNED_BYTES: usize = 256 * 1024 * 1024;

fn message_bytes(message: &ChatMessage) -> usize {
    encoded_size(message).unwrap_or(0)
}

pub(super) fn history_bytes(messages: &[ChatMessage]) -> usize {
    messages.iter().map(message_bytes).sum()
}

/// Lets `chat_id`'s history be dropped (`end_chat`: the registry cell goes, but
/// the cache stays). Every chat waits for this lock, and the history may be
/// hundreds of megabytes, so it is measured outside it.
pub(crate) fn unpin(cache: &Mutex<MessageCache>, chat_id: &str) {
    let mut unmeasured = {
        let mut cache = cache.lock_recover();
        cache.pinned.remove(chat_id);
        cache.shared(chat_id)
    };
    while let Some(history) = unmeasured {
        let bytes = history_bytes(&history);
        unmeasured = cache.lock_recover().record_bytes(chat_id, &history, bytes);
    }
}

impl MessageCache {
    /// Returns the history to measure instead when `measured` is no longer the cached one.
    fn record_bytes(
        &mut self,
        chat_id: &str,
        measured: &SharedHistory,
        bytes: usize,
    ) -> Option<SharedHistory> {
        if self.pinned.contains(chat_id) {
            return None;
        }
        let current = self.cache.get(chat_id)?;
        if !Arc::ptr_eq(current, measured) {
            return Some(Arc::clone(current));
        }
        self.unpinned_bytes.insert(chat_id.to_owned(), bytes);
        self.evict_if_needed(chat_id);
        None
    }

    /// Records the size of `chat_id`'s history if it can be dropped. A pinned
    /// one is not measured: it cannot be, and it may be hundreds of megabytes.
    pub(super) fn weigh(&mut self, chat_id: &str) {
        if self.pinned.contains(chat_id) {
            return;
        }
        if let Some(messages) = self.cache.get(chat_id) {
            self.unpinned_bytes
                .insert(chat_id.to_owned(), history_bytes(messages));
        }
    }

    pub(super) fn weigh_appended(&mut self, chat_id: &str, message: &ChatMessage) {
        if !self.pinned.contains(chat_id) {
            *self.unpinned_bytes.entry(chat_id.to_owned()).or_default() += message_bytes(message);
        }
    }

    pub(super) fn evict_if_needed(&mut self, current: &str) {
        self.evict_to(MAX_UNPINNED_BYTES, current);
    }

    /// Drops the oldest unpinned chats while the cache holds too many chats or
    /// the unpinned ones hold more than `max_bytes`. Bytes alone never drop
    /// `current`, the chat being written.
    pub(super) fn evict_to(&mut self, max_bytes: usize, current: &str) {
        loop {
            let too_many = self.cache.len() > MAX_CHATS;
            let too_big = self.unpinned_bytes.values().sum::<usize>() > max_bytes;
            if !too_many && !too_big {
                return;
            }
            let droppable =
                |id: &String| !self.pinned.contains(id) && (too_many || id.as_str() != current);
            let Some(index) = self.order.iter().position(droppable) else {
                return;
            };
            let oldest = self.order[index].clone();
            self.delete(&oldest);
        }
    }
}
