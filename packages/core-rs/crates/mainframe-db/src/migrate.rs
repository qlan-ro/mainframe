use crate::DbError;
use rusqlite::Connection;

type MigrationFn = fn(&Connection) -> Result<(), DbError>;

#[derive(Clone, Copy)]
pub struct Migration {
    pub version: i64,
    pub up: MigrationFn,
}

impl Migration {
    pub(crate) const fn new(version: i64, up: MigrationFn) -> Self {
        Self { version, up }
    }
}

pub fn has_column(db: &Connection, table: &str, column: &str) -> Result<bool, DbError> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info(?) WHERE name = ?)",
        [table, column],
        |row| row.get(0),
    )?)
}

/// `ALTER TABLE … ADD COLUMN` guard: runs `ddl` only when `table` lacks
/// `column`, so the step is idempotent over legacy databases.
pub fn add_column_if_missing(
    db: &Connection,
    table: &str,
    column: &str,
    ddl: &str,
) -> Result<(), DbError> {
    if !has_column(db, table, column)? {
        db.execute_batch(ddl)?;
    }
    Ok(())
}

/// A migration that adds one column through [`add_column_if_missing`].
macro_rules! column {
    ($version:expr, $table:literal, $column:literal, $definition:literal) => {
        $crate::migrate::Migration {
            version: $version,
            up: |db| {
                let ddl = concat!(
                    "ALTER TABLE ",
                    $table,
                    " ADD COLUMN ",
                    $column,
                    " ",
                    $definition
                );
                $crate::migrate::add_column_if_missing(db, $table, $column, ddl)
            },
        }
    };
}
pub(crate) use column;

/// Applies each migration with `current < version <= target` in order, each
/// in its own transaction that also stamps `PRAGMA user_version`, so a failed
/// step leaves the database at the previous version with none of its changes.
///
/// A database stamped above `target` was written by a newer build. It is
/// opened as is, with a warning: columns this build does not know about are
/// ignored, but writes may fail on constraints it cannot satisfy.
pub fn run_versioned(
    db: &Connection,
    migrations: &[Migration],
    target: i64,
) -> Result<(), DbError> {
    let current: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if current > target {
        tracing::warn!(
            schema_version = current,
            supported_version = target,
            "database schema is newer than this build supports; it was written by a newer release"
        );
    }
    for migration in migrations {
        if migration.version > current && migration.version <= target {
            let transaction = db.unchecked_transaction()?;
            (migration.up)(&transaction)?;
            transaction.pragma_update(None, "user_version", migration.version)?;
            transaction.commit()?;
        }
    }
    Ok(())
}

/// Runs a multi-statement SQL batch inside one transaction. The batch must not
/// contain `BEGIN`/`COMMIT` or a `PRAGMA journal_mode` change.
pub fn run_batch(db: &Connection, sql: &str) -> rusqlite::Result<()> {
    let transaction = db.unchecked_transaction()?;
    transaction.execute_batch(sql)?;
    transaction.commit()
}
