use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

/// `outgoing_handoffs` holds a chat offered to another member until the offer ends.
/// The continuation of a received one keeps its offer, so it can be finished after a restart.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS outgoing_handoffs (
            chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
            project_id TEXT NOT NULL,
            owner_id TEXT NOT NULL,
            recipient_id TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            offer_id TEXT UNIQUE,
            created_at TEXT NOT NULL
         );",
    )?;
    for (column, kind) in [
        ("offer_id", "TEXT"),
        ("offer_project_id", "TEXT"),
        ("offer_completed", "INTEGER NOT NULL DEFAULT 0"),
    ] {
        add_column_if_missing(
            db,
            "continuations",
            column,
            &format!("ALTER TABLE continuations ADD COLUMN {column} {kind}"),
        )?;
    }
    Ok(())
}
