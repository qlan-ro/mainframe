//! Migration 121: when an archived chat came back, so an old one isn't archived again at once.

use rusqlite::Connection;

use crate::{DbError, migrate::add_column_if_missing};

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    let ddl = "ALTER TABLE chats ADD COLUMN restored_at TEXT";
    add_column_if_missing(db, "chats", "restored_at", ddl)?;
    db.execute_batch(
        "CREATE TRIGGER IF NOT EXISTS chats_restored AFTER UPDATE OF status ON chats
         WHEN OLD.status = 'archived' AND NEW.status IS NOT 'archived'
         BEGIN
            UPDATE chats SET restored_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
         END;",
    )?;
    Ok(())
}
