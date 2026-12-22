use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

/// Named projects and their folder links. A folder may be linked to many
/// projects; `projects.path` stays the unique legacy identity.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    add_column_if_missing(
        db,
        "projects",
        "kind",
        "ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'path' \
         CHECK (kind IN ('path', 'named'))",
    )?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS project_folders (
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            position INTEGER NOT NULL,
            path TEXT NOT NULL,
            PRIMARY KEY (project_id, position),
            UNIQUE (project_id, path)
        );",
    )?;
    Ok(())
}
