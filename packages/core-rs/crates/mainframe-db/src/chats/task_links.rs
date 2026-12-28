//! The task a chat is for: links from before the daemon kept them, and the
//! first message that starts one.

use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, params};

use super::ChatsRepository;
use crate::DbError;
use crate::migrations::v98_task_started::HAS_MESSAGES;

impl ChatsRepository {
    /// Gives each named chat its task, unless the chat is gone or has one.
    /// Returns the ids of those that got one. A chat under way has started it.
    pub fn import_task_keys(&self, links: &[(String, String)]) -> Result<Vec<String>, DbError> {
        let now = now_iso8601();
        let sql = format!(
            "UPDATE chats SET task_key = ?2,
                    task_started_at = CASE WHEN {HAS_MESSAGES} THEN ?3 END
             WHERE id = ?1 AND task_key IS NULL AND deleted_at IS NULL"
        );
        let tx = self.db.unchecked_transaction()?;
        let mut linked = Vec::new();
        for (chat_id, task_key) in links {
            if tx.execute(&sql, [chat_id, task_key, &now])? == 1 {
                linked.push(chat_id.clone());
            }
        }
        tx.commit()?;
        Ok(linked)
    }

    /// Marks the chat's private task started and moves it to In progress if it
    /// is open. Returns when, or `None` if it was marked before or has no such
    /// task. The link of a Cloud task stays unmarked: only a client reaches it.
    pub fn start_task(&self, chat_id: &str) -> Result<Option<String>, DbError> {
        let now = now_iso8601();
        let tx = self.db.unchecked_transaction()?;
        let todo: Option<String> = tx
            .query_row(
                "UPDATE chats SET task_started_at = ?2
                 WHERE id = ?1 AND task_started_at IS NULL AND task_key LIKE 'todo:%'
                 RETURNING substr(task_key, 6)",
                params![chat_id, now],
                |row| row.get(0),
            )
            .optional()?;
        let Some(todo) = todo else {
            return Ok(None);
        };
        tx.execute(
            "UPDATE todos SET status = 'in_progress', updated_at = ?2
             WHERE id = ?1 AND status = 'open'",
            params![todo, now],
        )?;
        tx.commit()?;
        Ok(Some(now))
    }
}
