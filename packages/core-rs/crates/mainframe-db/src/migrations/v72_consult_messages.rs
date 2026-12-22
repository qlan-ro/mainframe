use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

/// The message a consult was asked from, in whichever chat asked it.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    add_column_if_missing(
        db,
        "project_bot_consults",
        "message_id",
        "ALTER TABLE project_bot_consults ADD COLUMN message_id TEXT",
    )
}
