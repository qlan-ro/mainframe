use crate::{DbError, migrate::add_column_if_missing};
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    add_column_if_missing(
        db,
        "chats",
        "archived_at",
        "ALTER TABLE chats ADD COLUMN archived_at TEXT",
    )?;
    db.execute_batch(
        "UPDATE chats SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
            WHERE status = 'archived' AND archived_at IS NULL;
         CREATE TRIGGER IF NOT EXISTS chats_archived_insert AFTER INSERT ON chats
         WHEN NEW.status = 'archived'
         BEGIN
            UPDATE chats SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id;
         END;
         CREATE TRIGGER IF NOT EXISTS chats_archived_change AFTER UPDATE OF status ON chats
         WHEN OLD.status IS NOT NEW.status AND (OLD.status = 'archived' OR NEW.status = 'archived')
         BEGIN
            UPDATE chats SET archived_at = CASE WHEN NEW.status = 'archived'
                THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') END WHERE id = NEW.id;
         END;",
    )?;
    Ok(())
}
