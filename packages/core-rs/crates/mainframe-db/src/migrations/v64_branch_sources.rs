use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS branch_sources (
            source_id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            ticket TEXT NOT NULL,
            prefix TEXT NOT NULL,
            row_count INTEGER NOT NULL CHECK(row_count BETWEEN 1 AND 5000)
         );
         CREATE INDEX IF NOT EXISTS branch_sources_chat ON branch_sources(chat_id);",
    )?;
    Ok(())
}
