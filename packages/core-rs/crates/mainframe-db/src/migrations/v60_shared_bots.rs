use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS shared_bot_definitions (
             bot_id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             instructions TEXT NOT NULL,
             project_instructions TEXT NOT NULL,
             knowledge TEXT NOT NULL,
             updated_at TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS shared_bot_sessions (
             id TEXT PRIMARY KEY,
             bot_id TEXT NOT NULL,
             membership_id TEXT NOT NULL,
             kind TEXT NOT NULL CHECK (kind IN ('direct', 'consult')),
             chat_id TEXT UNIQUE,
             retired INTEGER NOT NULL DEFAULT 0,
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL
         );
         CREATE UNIQUE INDEX IF NOT EXISTS shared_bot_sessions_direct
             ON shared_bot_sessions (bot_id, membership_id)
             WHERE kind = 'direct' AND retired = 0;
         CREATE TABLE IF NOT EXISTS shared_bot_requests (
             bot_id TEXT NOT NULL,
             membership_id TEXT NOT NULL,
             request_id TEXT NOT NULL,
             kind TEXT NOT NULL,
             question TEXT NOT NULL,
             session_id TEXT NOT NULL REFERENCES shared_bot_sessions(id),
             accepted_at TEXT,
             created_at TEXT NOT NULL,
             PRIMARY KEY (bot_id, membership_id, request_id)
         );",
    )?;
    Ok(())
}
