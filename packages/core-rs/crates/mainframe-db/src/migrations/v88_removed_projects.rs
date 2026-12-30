use rusqlite::Connection;

use crate::DbError;

/// The id a removed folder project had. Its tasks still carry it.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    Ok(db.execute_batch(
        "CREATE TABLE IF NOT EXISTS removed_projects (
            path TEXT PRIMARY KEY,
            project_id TEXT NOT NULL
        )",
    )?)
}
