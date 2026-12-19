use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    add_column_if_missing(
        db,
        "chats",
        "input_folders",
        "ALTER TABLE chats ADD COLUMN input_folders TEXT",
    )
}
