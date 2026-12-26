use mainframe_types::chat::Chat;
use rusqlite::OptionalExtension as _;

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
    /// The chat an earlier request with this id made. One that was archived or
    /// deleted since is over, so the next request may make another.
    pub fn requested(&self, request_id: &str) -> Result<Option<Chat>, DbError> {
        let sql = "SELECT id FROM chats
                   WHERE request_id = ? AND deleted_at IS NULL AND status <> 'archived'";
        let found = self.db.query_row(sql, [request_id], |row| row.get(0));
        let id: Option<String> = found.optional()?;
        id.map_or(Ok(None), |id| self.get(&id))
    }
}
