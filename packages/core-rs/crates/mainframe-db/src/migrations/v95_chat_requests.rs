use crate::DbError;
use crate::migrate::add_column_if_missing;
use rusqlite::Connection;

/// Recognises a repeated request for the same new chat.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    let ddl = "ALTER TABLE chats ADD COLUMN request_id TEXT";
    add_column_if_missing(db, "chats", "request_id", ddl)?;
    Ok(db.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_chats_request_id ON chats (request_id)
         WHERE request_id IS NOT NULL;",
    )?)
}
