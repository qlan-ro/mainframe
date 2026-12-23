use rusqlite::Connection;

use crate::DbError;

/// Drops the foreign key of `outgoing_handoffs`. Its row has to outlive a deleted
/// chat until the offer is withdrawn in Cloud, which this worker can't do itself.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE handoffs_without_key (
            chat_id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            owner_id TEXT NOT NULL,
            recipient_id TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            offer_id TEXT UNIQUE,
            created_at TEXT NOT NULL
         );
         INSERT INTO handoffs_without_key
         SELECT chat_id,project_id,owner_id,recipient_id,fingerprint,offer_id,created_at
         FROM outgoing_handoffs;
         DROP TABLE outgoing_handoffs;
         ALTER TABLE handoffs_without_key RENAME TO outgoing_handoffs;",
    )?;
    Ok(())
}
