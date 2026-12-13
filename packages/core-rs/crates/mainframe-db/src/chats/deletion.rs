//! `session/delete`'s soft delete: the row, its segments and its transcript
//! references stay stored, and every chat read (`query.rs`) skips it.

use mainframe_types::time::now_iso8601;

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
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
