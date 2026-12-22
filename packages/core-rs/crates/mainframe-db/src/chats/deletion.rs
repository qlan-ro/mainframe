//! `session/delete`'s soft delete: the row, its segments and its transcript
//! references stay stored, and every chat read (`query.rs`) skips it.

use mainframe_types::time::now_iso8601;

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
    pub fn automation_chat_ids(&self, runs: &[String]) -> Result<Vec<String>, DbError> {
        let mut stmt = self.db.prepare(
            "SELECT id FROM chats WHERE deleted_at IS NULL
             AND automation_run_id IN (SELECT value FROM json_each(?1))
             AND NOT (temporary = 1 AND parent_chat_id IS NOT NULL)
             ORDER BY rowid DESC",
        )?;
        let rows = stmt.query_map([serde_json::to_string(runs)?], |row| row.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Whether this call deleted the chat: `false` when it is unknown or
    /// already deleted.
    pub fn mark_deleted(&self, id: &str) -> Result<bool, DbError> {
        let changed = self.db.execute(
            "UPDATE chats SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
            rusqlite::params![now_iso8601(), id],
        )?;
        Ok(changed == 1)
    }
}
