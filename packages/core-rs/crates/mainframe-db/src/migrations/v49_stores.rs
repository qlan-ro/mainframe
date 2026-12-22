use crate::DbError;
use rusqlite::{Connection, OpenFlags};
use std::path::Path;
mod todos;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    if db.table_exists(None, "consolidated_stores")? {
        return Ok(());
    }
    let path = if db.table_exists(Some("temp"), "configured_path")? {
        db.query_row("SELECT path FROM temp.configured_path", [], |row| {
            row.get::<_, String>(0)
        })?
    } else {
        db.path().unwrap_or_default().to_owned()
    };
    let dir = Path::new(&path)
        .parent()
        .filter(|_| Path::new(&path).ends_with("mainframe.db"));
    ensure_empty(db)?;
    db.execute_batch(include_str!("v49_stores/automations.sql"))?;
    if let Some(src) = legacy(dir, "automations.db")? {
        let v = version(&src, 1)?;
        for table in [
            "automations",
            "automation_runs",
            "automation_interactions",
            "automation_webhook_state",
        ] {
            copy(
                &src,
                db,
                table,
                v == 1 && table != "automation_webhook_state",
            )?;
        }
    }
    todos::import(db, legacy(dir, "plugins/todos/data.db")?.as_ref())?;
    db.execute_batch(
        "CREATE TABLE consolidated_stores (version INTEGER PRIMARY KEY);
        INSERT INTO consolidated_stores VALUES (49);
        CREATE INDEX idx_chat_run ON chats(automation_run_id) WHERE automation_run_id IS NOT NULL;",
    )?;
    Ok(())
}

fn legacy(dir: Option<&Path>, file: &str) -> Result<Option<Connection>, DbError> {
    let Some(dir) = dir else { return Ok(None) };
    let path = dir.join(file);
    if !path.try_exists()? {
        return Ok(None);
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.execute_batch("BEGIN")?;
    Ok(Some(db))
}

fn version(src: &Connection, max: i64) -> Result<i64, DbError> {
    let version = src.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if !(0..=max).contains(&version) {
        return Err(DbError::Invariant(format!(
            "Unsupported legacy schema version {version}"
        )));
    }
    Ok(version)
}

fn copy(src: &Connection, db: &Connection, table: &str, required: bool) -> Result<(), DbError> {
    if !required && !src.table_exists(None, table)? {
        return Ok(());
    }
    let mut read = src.prepare(&format!("SELECT * FROM {table}"))?;
    let fields = read.column_names().collect::<Vec<_>>();
    let target = db.prepare(&format!("SELECT * FROM {table}"))?;
    if fields
        .iter()
        .any(|name| !target.column_names().any(|field| field == *name))
    {
        return Err(DbError::Invariant(format!("Unknown columns in {table}")));
    }
    let columns = fields.join(",");
    let parameters = vec!["?"; fields.len()].join(",");
    let count = fields.len();
    let mut insert = db.prepare(&format!(
        "INSERT INTO {table} ({columns}) VALUES ({parameters})"
    ))?;
    let mut rows = read.query([])?;
    while let Some(row) = rows.next()? {
        let values = (0..count)
            .map(|i| row.get::<_, rusqlite::types::Value>(i))
            .collect::<Result<Vec<_>, _>>()?;
        insert.execute(rusqlite::params_from_iter(values))?;
    }
    Ok(())
}

fn ensure_empty(db: &Connection) -> Result<(), DbError> {
    for table in [
        "automations",
        "automation_runs",
        "automation_interactions",
        "automation_webhook_state",
        "todos",
        "todo_numbers",
        "todo_reserved_numbers",
        "github_links",
        "github_pairs",
        "github_touch",
        "github_runs",
        "github_report_rows",
    ] {
        if db.table_exists(None, table)? {
            return Err(DbError::Invariant(format!(
                "Store migration would overwrite {table}"
            )));
        }
    }
    Ok(())
}
