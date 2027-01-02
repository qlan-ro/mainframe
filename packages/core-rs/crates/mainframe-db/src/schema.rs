use rusqlite::Connection;

use crate::DbError;
use crate::migrations::{LATEST_VERSION, run_migrations};

pub fn initialize_schema(db: &Connection) -> Result<(), DbError> {
    run_migrations(db, LATEST_VERSION)
}

/// [`initialize_schema`] for a database that was just opened.
#[cfg(not(any(test, feature = "test-support")))]
pub fn prepare(db: &mut Connection) -> Result<(), DbError> {
    initialize_schema(db)
}

#[cfg(any(test, feature = "test-support"))]
pub use test_copy::prepare;

#[cfg(any(test, feature = "test-support"))]
#[path = "schema_test_copy.rs"]
mod test_copy;
