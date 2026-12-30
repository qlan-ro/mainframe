//! The tool calls that wait for the person's permission. A transcript shows such
//! a call exactly like one that was cut off while it ran.

use rusqlite::OptionalExtension as _;

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
    pub fn asked_calls(&self, chat_id: &str) -> Result<Vec<String>, DbError> {
        let stored: Option<Option<String>> = self
            .db
            .query_row(
                "SELECT asked_calls FROM chats WHERE id = ?1",
                [chat_id],
                |row| row.get(0),
            )
            .optional()?;
        let calls = stored.flatten().map(|calls| serde_json::from_str(&calls));
        Ok(calls.transpose()?.unwrap_or_default())
    }

    pub fn set_asked_calls(&self, chat_id: &str, calls: &[String]) -> Result<(), DbError> {
        let calls = (!calls.is_empty())
            .then(|| serde_json::to_string(calls))
            .transpose()?;
        self.db.execute(
            "UPDATE chats SET asked_calls = ?2 WHERE id = ?1 AND asked_calls IS NOT ?2",
            rusqlite::params![chat_id, calls],
        )?;
        Ok(())
    }
}
