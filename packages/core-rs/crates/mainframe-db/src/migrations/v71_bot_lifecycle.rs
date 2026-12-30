use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

/// Bot memory, and removal that keeps the row so past conversations and
/// consults still name their bot. A removed coordinator makes room for the next.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    for table in ["project_bots", "personal_bots"] {
        for (column, definition) in [
            ("memory", "TEXT NOT NULL DEFAULT ''"),
            ("removed_at", "TEXT"),
        ] {
            add_column_if_missing(
                db,
                table,
                column,
                &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
            )?;
        }
    }
    db.execute_batch(
        "DROP INDEX IF EXISTS idx_project_bots_coordinator;
         CREATE UNIQUE INDEX idx_project_bots_coordinator
             ON project_bots(project_id) WHERE coordinator = 1 AND removed_at IS NULL;",
    )?;
    Ok(())
}
