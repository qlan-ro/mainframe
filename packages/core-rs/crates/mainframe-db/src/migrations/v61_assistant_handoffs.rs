use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS assistant_handoffs (
             request_id TEXT PRIMARY KEY,
             home_chat_id TEXT NOT NULL,
             project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
             mode TEXT NOT NULL CHECK (mode IN ('ask', 'continue', 'delegate')),
             text TEXT NOT NULL,
             bot_name TEXT,
             chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
             accepted_at TEXT,
             created_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_assistant_handoffs_home
             ON assistant_handoffs(home_chat_id, created_at);",
    )?;
    Ok(())
}
