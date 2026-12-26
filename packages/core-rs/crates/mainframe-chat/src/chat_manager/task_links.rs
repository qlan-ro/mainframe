use super::{ChatManager, ChatShared};
use mainframe_types::chat::Chat;
use mainframe_types::events::DaemonEvent;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Shows the task a chat was given in the store after it was made.
    pub fn show_task_link(&self, chat_id: &str) {
        let stored = self.shared.deps.chats_get(chat_id);
        if let Some(stored) = self.shared.best_effort(chat_id, stored, None)
            && let Some(cell) = self.get_active(chat_id)
        {
            let chat = &mut cell.lock_recover().chat;
            chat.task_key = stored.task_key;
            chat.task_started_at = stored.task_started_at;
        }
        self.emit_chat_updated(chat_id);
    }
}

fn has_task_to_start(chat: &Chat) -> bool {
    let private = |key: &String| key.starts_with("todo:");
    chat.task_started_at.is_none() && chat.task_key.as_ref().is_some_and(private)
}

impl ChatShared {
    /// A message of the chat went in, which starts the chat's task the first
    /// time. Call it before the update that shows the message: a client that
    /// saw its message then finds the task moved.
    pub(crate) fn message_inserted(&self, chat_id: &str) {
        let Some(mut chat) = self.chat_or_db(chat_id).filter(has_task_to_start) else {
            return;
        };
        let started = self.deps.start_task(chat_id);
        let Some(at) = self.best_effort(chat_id, started, None) else {
            return;
        };
        if let Some(cell) = self.active(chat_id) {
            let live = &mut cell.lock_recover().chat;
            live.task_started_at = Some(at);
            chat = live.clone();
        } else {
            chat.task_started_at = Some(at);
        }
        self.emit(DaemonEvent::ChatUpdated { chat, reason: None });
    }
}
