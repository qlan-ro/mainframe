//! A test program opens hundreds of databases, and all migrations together take about 0.3 seconds.
use std::sync::{Mutex, PoisonError};

use mainframe_types::time::now_iso8601;
use rusqlite::Connection;
use rusqlite::backup::{Backup, StepResult};

use super::initialize_schema;
use crate::DbError;
use crate::older_stores::{date_imports, older_store_exists};

static MIGRATED: Mutex<Option<Connection>> = Mutex::new(None);

/// [`initialize_schema`] for a database that was just opened. A new one becomes a copy of
/// an empty database that this process migrated once, unless it has older stores to import.
pub fn prepare(db: &mut Connection) -> Result<(), DbError> {
    if !older_store_exists(db)? {
        let mut migrated = MIGRATED.lock().unwrap_or_else(PoisonError::into_inner);
        // Checked under the lock, since another thread may be opening the same file.
        if is_new(db)? {
            if migrated.is_none() {
                let source = Connection::open_in_memory()?;
                initialize_schema(&source)?;
                *migrated = Some(source);
            }
            if let Some(source) = migrated.as_ref()
                && Backup::new(source, db)?.step(-1)? != StepResult::Done
            {
                return Err(DbError::Invariant("The new database is in use".into()));
            }
            renew(db)?;
        }
    }
    initialize_schema(db)
}

fn is_new(db: &Connection) -> Result<bool, DbError> {
    let sql = "SELECT NOT EXISTS (SELECT 1 FROM main.sqlite_schema)";
    let empty: bool = db.query_row(sql, [], |row| row.get(0))?;
    let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    Ok(empty && version == 0)
}

/// Replaces what the migrations draw at random or take from the clock.
fn renew(db: &Connection) -> Result<(), DbError> {
    db.execute_batch("UPDATE project_consult_origin SET id = lower(hex(randomblob(16)))")?;
    let sql = "UPDATE projects SET created_at = ?1, last_opened_at = ?1";
    db.execute(sql, [now_iso8601()])?;
    date_imports(db)
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_types::time::now_ms;
    use std::collections::BTreeMap;

    const RENEWED: &str = "UPDATE project_consult_origin SET id = 'renewed';
        UPDATE projects SET created_at = '', last_opened_at = '';
        UPDATE consolidated_stores SET automations_imported_at = 0, tasks_imported_at = 0;";

    fn opened(prepare: impl Fn(&mut Connection) -> Result<(), DbError>) -> Connection {
        let mut db = Connection::open_in_memory().unwrap();
        prepare(&mut db).unwrap();
        db
    }

    /// The definition and the rows of every table and index, without what [`renew`] replaces.
    fn contents(db: &Connection) -> BTreeMap<String, Vec<String>> {
        db.execute_batch(RENEWED).unwrap();
        let mut tables = BTreeMap::new();
        let mut names = db
            .prepare("SELECT name, type, coalesce(sql, '') FROM sqlite_schema")
            .unwrap();
        let found = names
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap();
        for entry in found {
            let (name, kind, sql): (String, String, String) = entry.unwrap();
            let mut lines = vec![sql];
            if kind == "table" {
                let mut rows = db.prepare(&format!("SELECT * FROM \"{name}\"")).unwrap();
                let width = rows.column_count();
                let mut rows = rows.query([]).unwrap();
                while let Some(row) = rows.next().unwrap() {
                    let cells = (0..width).map(|i| format!("{:?}", row.get_ref(i).unwrap()));
                    lines.push(cells.collect::<Vec<_>>().join("|"));
                }
            }
            tables.insert(name, lines);
        }
        tables
    }

    #[test]
    fn a_copy_holds_what_the_migrations_create() {
        let migrated = || contents(&opened(|db| initialize_schema(db)));
        let expected = migrated();
        assert_eq!(migrated(), expected, "renew() misses a value");
        assert_eq!(contents(&opened(prepare)), expected);
    }

    #[test]
    fn every_copy_gets_its_own_id_and_times() {
        let sql = "SELECT o.id, automations_imported_at, tasks_imported_at, p.created_at
            FROM project_consult_origin o, consolidated_stores, projects p";
        let read = |db: Connection| -> (String, i64, i64, String) {
            db.query_row(sql, [], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })
            .unwrap()
        };
        let first = read(opened(prepare));
        let read_at = now_ms();
        while now_ms() == read_at {}
        let second = read(opened(prepare));
        assert_ne!(first.0, second.0);
        assert!(second.1 > first.1 && second.2 > first.2 && second.3 > first.3);
    }

    #[test]
    fn two_threads_that_open_one_new_file_keep_each_others_rows() {
        let dir = tempfile::tempdir().unwrap();
        for round in 0..20 {
            let path = dir.path().join(format!("{round}.db"));
            let open = || crate::open_sqlite(&path, crate::OpenOptions::default()).unwrap();
            let connections = ["one", "two"].map(|name| (name, open()));
            std::thread::scope(|scope| {
                for (name, mut db) in connections {
                    scope.spawn(move || {
                        prepare(&mut db).unwrap();
                        let sql = "INSERT INTO settings VALUES (?1, 'test', ?1, '1', 'now')";
                        db.execute(sql, [name]).unwrap();
                    });
                }
            });
            let db = Connection::open(&path).unwrap();
            let count = "SELECT count(*) FROM settings WHERE category = 'test'";
            let rows: i64 = db.query_row(count, [], |row| row.get(0)).unwrap();
            assert_eq!(rows, 2);
        }
    }
}
