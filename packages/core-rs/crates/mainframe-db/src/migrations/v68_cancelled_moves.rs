use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS cancelled_session_moves (
             chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
             move_id TEXT NOT NULL,
             PRIMARY KEY (chat_id, move_id)
         );",
    )?;
    Ok(())
}
