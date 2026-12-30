use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

/// Personal specialists: one definition listed in every regular project of
/// this worker, through a per-project row that keeps that project's chats.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS personal_bots (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            instructions TEXT NOT NULL DEFAULT '',
            skills TEXT NOT NULL DEFAULT '[]',
            delegation TEXT NOT NULL DEFAULT 'ask' CHECK (delegation IN ('ask', 'manual')),
            adapter_id TEXT,
            model TEXT,
            created_at TEXT NOT NULL
        );",
    )?;
    add_column_if_missing(
        db,
        "project_bots",
        "personal_id",
        "ALTER TABLE project_bots ADD COLUMN personal_id TEXT \
         REFERENCES personal_bots(id) ON DELETE CASCADE",
    )?;
    db.execute_batch(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_project_bots_personal
            ON project_bots(personal_id, project_id) WHERE personal_id IS NOT NULL;",
    )?;
    Ok(())
}
