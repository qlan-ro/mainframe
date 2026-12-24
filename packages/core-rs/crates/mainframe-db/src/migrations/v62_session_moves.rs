use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS session_moves (
             chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
             move_id TEXT NOT NULL,
             worker_id TEXT NOT NULL,
             project_id TEXT NOT NULL,
             fingerprint TEXT NOT NULL,
             committed_at TEXT NOT NULL
         );",
    )?;
    Ok(())
}
