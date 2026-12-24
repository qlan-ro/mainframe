use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS artifact_draft_previous (
            draft_id TEXT PRIMARY KEY NOT NULL
                REFERENCES artifact_drafts(id) ON DELETE CASCADE,
            revision INTEGER NOT NULL CHECK (revision >= 1),
            chat_id TEXT NOT NULL,
            changed_at TEXT NOT NULL,
            edited_since INTEGER NOT NULL DEFAULT 0 CHECK (edited_since IN (0, 1))
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS artifact_draft_previous_files (
            draft_id TEXT NOT NULL
                REFERENCES artifact_draft_previous(draft_id) ON DELETE CASCADE,
            path TEXT NOT NULL,
            content BLOB NOT NULL,
            PRIMARY KEY (draft_id, path)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS artifact_preview_permissions (
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            kind TEXT NOT NULL CHECK (kind IN ('draft', 'published')),
            artifact_id TEXT NOT NULL,
            version INTEGER NOT NULL CHECK (version >= 1),
            network INTEGER NOT NULL CHECK (network IN (0, 1)),
            saved_data INTEGER NOT NULL CHECK (saved_data IN (0, 1)),
            actions INTEGER NOT NULL CHECK (actions IN (0, 1)),
            data TEXT,
            PRIMARY KEY (project_id, kind, artifact_id, version)
        );",
    )?;
    Ok(())
}
