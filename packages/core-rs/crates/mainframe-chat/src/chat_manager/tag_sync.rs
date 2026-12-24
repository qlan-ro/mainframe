use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub fn loaded_chat_ids(&self) -> Vec<String> {
        let chats = self.shared.active_chats.iter();
        chats.map(|entry| entry.key().clone()).collect()
    }

    /// Mirrors a chat's stored tags onto its loaded copy and broadcasts the
    /// chat, unless the loaded copy already has them.
    pub fn sync_chat_tags(&self, chat_id: &str, tags: Vec<String>) {
        if let Some(cell) = self.get_active(chat_id) {
            let mut guard = cell.lock_recover();
            let tags = Some(tags);
            if guard.chat.tags == tags {
                return;
            }
            guard.chat.tags = tags;
        }
        self.emit_chat_updated(chat_id);
    }
}
