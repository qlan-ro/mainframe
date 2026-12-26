use super::ChatManager;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Shows the task a chat was given in the store after it was made.
    pub fn show_task_key(&self, chat_id: &str, task_key: &str) {
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().chat.task_key = Some(task_key.to_owned());
        }
        self.emit_chat_updated(chat_id);
    }
}
