use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS continuations (
            move_id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            fingerprint TEXT NOT NULL,
            root TEXT NOT NULL,
            worktree_dir TEXT NOT NULL,
            payload TEXT,
            chat_id TEXT,
            created_at TEXT NOT NULL,
            CHECK ((chat_id IS NULL) != (payload IS NULL))
         );",
    )?;
    Ok(())
}
