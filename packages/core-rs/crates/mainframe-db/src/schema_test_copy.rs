//! A test program opens hundreds of databases, and all migrations together take about 0.3 seconds.
use std::sync::{Mutex, PoisonError};

use rusqlite::Connection;
use rusqlite::backup::Backup;

use super::initialize_schema;
use crate::DbError;

static MIGRATED: Mutex<Option<Connection>> = Mutex::new(None);

/// Values that a migration draws at random, so that no two installations share them.
const OWN_VALUES: &str = "UPDATE project_consult_origin SET id = lower(hex(randomblob(16)))";

/// [`initialize_schema`] for a database that was just opened. A new one becomes a copy of
/// an empty database that this process migrated once.
pub fn prepare(db: &mut Connection) -> Result<(), DbError> {
    let new: bool = db.query_row(
        "SELECT NOT EXISTS (SELECT 1 FROM main.sqlite_schema)",
        [],
        |row| row.get(0),
    )?;
    let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if new && version == 0 {
        let mut migrated = MIGRATED.lock().unwrap_or_else(PoisonError::into_inner);
        if migrated.is_none() {
            let source = Connection::open_in_memory()?;
            initialize_schema(&source)?;
            *migrated = Some(source);
        }
        if let Some(source) = migrated.as_ref() {
            Backup::new(source, db)?.step(-1)?;
        }
        db.execute_batch(OWN_VALUES)?;
    }
    initialize_schema(db)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    type Tables = BTreeMap<String, Vec<String>>;

    /// The definition and the rows of every table and index.
    fn contents(db: &Connection) -> Tables {
        let mut tables = Tables::new();
        let mut names = db
            .prepare("SELECT name, type, coalesce(sql, '') FROM sqlite_schema ORDER BY name")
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

    fn opened(prepare: impl Fn(&mut Connection) -> Result<(), DbError>) -> Tables {
        let mut db = Connection::open_in_memory().unwrap();
        prepare(&mut db).unwrap();
        contents(&db)
    }

    fn differing(a: &Tables, b: &Tables) -> Vec<String> {
        assert!(a.keys().eq(b.keys()));
        let names = a.keys().filter(|name| a[*name] != b[*name]);
        names.cloned().collect()
    }

    #[test]
    fn a_copied_database_differs_from_a_migrated_one_only_in_its_random_values() {
        let migrated = || opened(|db| initialize_schema(db));
        let random = differing(&migrated(), &migrated());
        assert_eq!(random, ["project_consult_origin"]);
        assert_eq!(differing(&opened(prepare), &migrated()), random);
        assert_eq!(differing(&opened(prepare), &opened(prepare)), random);
    }
}
