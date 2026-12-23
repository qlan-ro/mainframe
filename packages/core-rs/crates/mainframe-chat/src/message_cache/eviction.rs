//! What bounds the cached histories no registry cell pins: their number, and
//! the bytes they hold together. A chat with a live cell (every chat on
//! screen) is never dropped here; the registry's own bound (idle offload, end,
//! archive, discard) covers those.

use mainframe_types::chat::ChatMessage;
use mainframe_types::encoded_size::encoded_size;

use super::MessageCache;

pub(super) const MAX_CHATS: usize = 50;
const MAX_UNPINNED_BYTES: usize = 256 * 1024 * 1024;

fn message_bytes(message: &ChatMessage) -> usize {
    encoded_size(message).unwrap_or(0)
}

pub(super) fn history_bytes(messages: &[ChatMessage]) -> usize {
    messages.iter().map(message_bytes).sum()
}

impl MessageCache {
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
