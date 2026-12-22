use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS artifact_draft_bases (
            draft_id TEXT PRIMARY KEY NOT NULL
                REFERENCES artifact_drafts(id) ON DELETE CASCADE,
            cloud_project_id TEXT NOT NULL,
            membership_id TEXT NOT NULL,
            artifact_id TEXT NOT NULL,
            version INTEGER NOT NULL CHECK (version >= 1)
        ) WITHOUT ROWID;",
    )?;
    Ok(())
}
