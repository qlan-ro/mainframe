use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS artifact_drafts (
            id TEXT PRIMARY KEY NOT NULL,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            entrypoint TEXT NOT NULL,
            revision INTEGER NOT NULL CHECK (revision >= 1),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS artifact_drafts_by_project
            ON artifact_drafts(project_id, updated_at DESC, id);
        CREATE TABLE IF NOT EXISTS artifact_draft_files (
            draft_id TEXT NOT NULL REFERENCES artifact_drafts(id) ON DELETE CASCADE,
            path TEXT NOT NULL,
            content BLOB NOT NULL,
            PRIMARY KEY (draft_id, path)
        ) WITHOUT ROWID;",
    )?;
    Ok(())
}
