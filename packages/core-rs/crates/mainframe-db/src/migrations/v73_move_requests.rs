use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS session_move_requests (
             id TEXT PRIMARY KEY,
             chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
             target_kind TEXT CHECK (target_kind IN ('worker', 'member')),
             target_name TEXT,
             reason TEXT NOT NULL,
             next_step TEXT,
             status TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'withdrawn', 'declined', 'accepted')),
             created_at TEXT NOT NULL,
             decided_at TEXT,
             CHECK ((target_kind IS NULL) = (target_name IS NULL))
         );
         CREATE UNIQUE INDEX IF NOT EXISTS idx_session_move_requests_pending
             ON session_move_requests(chat_id) WHERE status = 'pending';",
    )?;
    Ok(())
}
