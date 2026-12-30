use crate::DbError;
use crate::migrate::has_column;
use rusqlite::Connection;

// Older imports and published local drafts look alike, so only drafts without a base count as local.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    if has_column(db, "artifact_drafts", "locally_created")? {
        return Ok(());
    }
    db.execute_batch(
        "ALTER TABLE artifact_drafts ADD COLUMN locally_created INTEGER NOT NULL DEFAULT 0
            CHECK (locally_created IN (0, 1));
         UPDATE artifact_drafts SET locally_created = 1
            WHERE id NOT IN (SELECT draft_id FROM artifact_draft_bases);",
    )?;
    Ok(())
}
