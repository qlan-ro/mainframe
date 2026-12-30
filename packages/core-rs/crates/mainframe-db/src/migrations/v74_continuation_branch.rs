use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

/// Kept beside the payload, which activation clears, so a retried activation still finds them.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    for column in ["branch", "next_step"] {
        add_column_if_missing(
            db,
            "continuations",
            column,
            &format!("ALTER TABLE continuations ADD COLUMN {column} TEXT"),
        )?;
    }
    Ok(())
}
