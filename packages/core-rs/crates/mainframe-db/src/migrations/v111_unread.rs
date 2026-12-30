//! When a chat ended without the person seeing it, for all their devices.

use rusqlite::Connection;

use crate::{DbError, migrate::add_column_if_missing};

/// A failure stays unread until a device that has seen it says so. What ended well was
/// only ever marked in a running app's memory, so it counts as read.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    let ddl = "ALTER TABLE chats ADD COLUMN unread_at TEXT";
    add_column_if_missing(db, "chats", "unread_at", ddl)?;
    db.execute("UPDATE chats SET unread_at = failed_at", [])?;
    Ok(())
}
