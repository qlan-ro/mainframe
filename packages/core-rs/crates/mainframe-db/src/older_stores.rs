//! The files that held tasks and automations before `mainframe.db` took them over. An older
//! version still writes there, and nothing imports that again.

use std::path::{Path, PathBuf};

use mainframe_types::time::now_ms;
use rusqlite::{Connection, OptionalExtension};

use crate::migrate::add_column_if_missing;
use crate::migrations::v49_stores::{data_dir, legacy};
use crate::{DatabaseManager, DbError};

/// An older file that changed after the import.
#[derive(Debug, PartialEq, Eq)]
pub struct OlderStore {
    pub holds: &'static str,
    pub path: PathBuf,
}

struct Store {
    holds: &'static str,
    file: &'static str,
    table: &'static str,
    /// SQL for a row's last change, in epoch milliseconds.
    changed: &'static str,
    /// The column of `consolidated_stores` with the time of its import.
    imported_at: &'static str,
}

const STORES: [Store; 2] = [
    Store {
        holds: "tasks",
        file: "plugins/todos/data.db",
        table: "todos",
        changed: "CAST(ROUND((julianday(updated_at) - 2440587.5) * 86400000) AS INTEGER)",
        imported_at: "tasks_imported_at",
    },
    Store {
        holds: "automations",
        file: "automations.db",
        table: "automations",
        changed: "updated_at",
        imported_at: "automations_imported_at",
    },
];

impl Store {
    fn open(&self, dir: &Path) -> Result<Option<Connection>, DbError> {
        let Some(older) = legacy(Some(dir), self.file)? else {
            return Ok(None);
        };
        Ok(older.table_exists(None, self.table)?.then_some(older))
    }

    fn last_change(&self, dir: &Path) -> Result<Option<i64>, DbError> {
        let Some(older) = self.open(dir)? else {
            return Ok(None);
        };
        let sql = format!("SELECT MAX({}) FROM {}", self.changed, self.table);
        Ok(older.query_row(&sql, [], |row| row.get(0))?)
    }

    /// The imported time of a row that the older file has a newer version of.
    fn time_before_an_edit(&self, db: &Connection, dir: &Path) -> Result<Option<i64>, DbError> {
        let Some(older) = self.open(dir)? else {
            return Ok(None);
        };
        let Self { changed, table, .. } = self;
        let mut rows = older.prepare(&format!("SELECT id, {changed} FROM {table}"))?;
        let mut imported = db.prepare(&format!("SELECT {changed} FROM {table} WHERE id = ?"))?;
        let mut first = None;
        for row in rows.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get(1)?)))? {
            let (id, older): (_, Option<i64>) = row?;
            let here: Option<i64> = imported
                .query_row([id], |row| row.get(0))
                .optional()?
                .flatten();
            let edited = here.filter(|here| older.is_some_and(|older| older > *here));
            first = first.into_iter().chain(edited).min();
        }
        Ok(first)
    }
}

/// Writes down when each store was imported. An import from before this was kept has no
/// date, but what was edited since shows that it was earlier.
pub(crate) fn date_imports(db: &Connection) -> Result<(), DbError> {
    let dir = data_dir(db)?;
    for store in &STORES {
        let column = store.imported_at;
        let ddl = format!("ALTER TABLE consolidated_stores ADD COLUMN {column} INTEGER");
        add_column_if_missing(db, "consolidated_stores", column, &ddl)?;
        let edited = dir
            .as_deref()
            .and_then(|dir| readable(store, store.time_before_an_edit(db, dir)));
        let sql = format!("UPDATE consolidated_stores SET {column} = ?");
        db.execute(&sql, [edited.unwrap_or_else(now_ms)])?;
    }
    Ok(())
}

#[cfg(any(test, feature = "test-support"))]
pub(crate) fn older_store_exists(db: &Connection) -> Result<bool, DbError> {
    let Some(dir) = data_dir(db)? else {
        return Ok(false);
    };
    for store in &STORES {
        if dir.join(store.file).try_exists()? {
            return Ok(true);
        }
    }
    Ok(false)
}

/// A file that can't be read says nothing, and stops neither the update nor the others.
fn readable(store: &Store, read: Result<Option<i64>, DbError>) -> Option<i64> {
    read.unwrap_or_else(|error| {
        tracing::warn!(file = store.file, %error, "older store could not be read");
        None
    })
}

impl DatabaseManager {
    pub fn older_stores_changed(&self) -> Result<Vec<OlderStore>, DbError> {
        let db = self.connection();
        let Some(dir) = data_dir(db)? else {
            return Ok(Vec::new());
        };
        let mut changed = Vec::new();
        for store in &STORES {
            let sql = format!("SELECT {} FROM consolidated_stores", store.imported_at);
            let imported_at: i64 = db.query_row(&sql, [], |row| row.get(0))?;
            let last = readable(store, store.last_change(&dir));
            if last.is_some_and(|last| last > imported_at) {
                changed.push(OlderStore {
                    holds: store.holds,
                    path: dir.join(store.file),
                });
            }
        }
        Ok(changed)
    }
}

#[cfg(test)]
#[path = "older_stores_tests.rs"]
mod tests;
