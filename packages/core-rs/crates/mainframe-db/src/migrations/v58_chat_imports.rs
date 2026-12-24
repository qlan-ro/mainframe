use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS chat_imports (
             id TEXT PRIMARY KEY,
             chat_id TEXT NOT NULL UNIQUE REFERENCES chats(id) ON DELETE CASCADE,
             project_id TEXT NOT NULL,
             request_id TEXT NOT NULL,
             rows TEXT NOT NULL,
             created_at TEXT NOT NULL,
             UNIQUE (project_id, request_id)
         );",
    )?;
    Ok(())
}
