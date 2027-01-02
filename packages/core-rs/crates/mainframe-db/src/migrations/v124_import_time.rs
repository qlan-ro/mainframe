//! Migration 124: when `mainframe.db` took over the older stores, to tell later changes in them.

use rusqlite::Connection;

use crate::{DbError, older_stores};

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    older_stores::date_imports(db)
}
