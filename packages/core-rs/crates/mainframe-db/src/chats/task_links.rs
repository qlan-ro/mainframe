//! Tasks named for chats that started before the daemon kept the link.

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
    /// Gives each named chat its task, unless the chat is gone or has one.
    /// Returns the ids of those that got one.
    pub fn import_task_keys(&self, links: &[(String, String)]) -> Result<Vec<String>, DbError> {
        let tx = self.db.unchecked_transaction()?;
        let mut linked = Vec::new();
        for (chat_id, task_key) in links {
            let changed = tx.execute(
                "UPDATE chats SET task_key = ?2
                 WHERE id = ?1 AND task_key IS NULL AND deleted_at IS NULL",
                [chat_id, task_key],
            )?;
            if changed == 1 {
                linked.push(chat_id.clone());
            }
        }
        tx.commit()?;
        Ok(linked)
    }
}
