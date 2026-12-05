use rusqlite::Connection;

use crate::DbError;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS turn_bookmarks (
            chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
            message_id TEXT NOT NULL,
            excerpt TEXT NOT NULL,
            turn_time INTEGER NOT NULL,
            PRIMARY KEY (chat_id, message_id)
        );",
    )?;
    Ok(())
}
