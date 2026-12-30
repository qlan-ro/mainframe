//! What the person has seen of a chat, on any of their devices.
use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// The person saw the chat as it was at `seen_at`. What ended later stays unread.
    pub fn mark_read(&self, chat_id: &str, seen_at: &str) -> bool {
        let Some(mut chat) = self.get_chat(chat_id) else {
            return false;
        };
        let unread = |at: &Option<String>| at.as_deref().is_some_and(|at| at <= seen_at);
        if !unread(&chat.unread_at) {
            return true;
        }
        if let Some(cell) = self.get_active(chat_id) {
            let live = &mut cell.lock_recover().chat;
            if !unread(&live.unread_at) {
                return true;
            }
            live.unread_at = None;
        }
        chat.unread_at = None;
        let patch = ChatPatch {
            unread_at: Some(None),
            ..Default::default()
        };
        let update = self.shared.prepare_live_update(chat_id, &patch);
        let parent = chat.parent_chat_id.clone().flatten();
        let parent = parent.filter(|_| super::side_chat::is_side_chat(&chat));
        update.emit(chat, None);
        // The side chat's mark shows on its parent's row.
        if let Some(parent) = parent.and_then(|id| self.get_chat(&id)) {
            self.shared.emit(DaemonEvent::ChatUpdated {
                chat: parent,
                reason: None,
            });
        }
        true
    }
}
