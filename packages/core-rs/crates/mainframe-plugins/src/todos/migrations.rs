//! The todos plugin's `data.db` schema through the shared versioned runner.
//! Version 1 folds the historical ad-hoc steps (the base table, the columns
//! added later, the row-number backfill) and the GitHub sync tables into one
//! transaction, so a database the old runner left at `user_version` 0
//! converges idempotently.

use mainframe_db::DbError;
use mainframe_db::migrate::{Migration, add_column_if_missing, has_column, run_versioned};
use rusqlite::Connection;

use crate::PluginError;
use crate::context::PluginContext;
use crate::todos_github::schema::apply_github_schema;

const TARGET_VERSION: i64 = 3;

const BASE_DDL: &str = "
CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL DEFAULT 0,
  project_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  type TEXT NOT NULL DEFAULT 'feature',
  priority TEXT NOT NULL DEFAULT 'medium',
  labels TEXT NOT NULL DEFAULT '[]',
  assignees TEXT NOT NULL DEFAULT '[]',
  milestone TEXT,
  dependencies TEXT NOT NULL DEFAULT '[]',
  order_index REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);";

/// Columns added after the first release, for databases created before them.
const COLUMN_ADDS: &[(&str, &str)] = &[
    (
        "project_id",
        "ALTER TABLE todos ADD COLUMN project_id TEXT NOT NULL DEFAULT ''",
    ),
    (
        "dependencies",
        "ALTER TABLE todos ADD COLUMN dependencies TEXT NOT NULL DEFAULT '[]'",
    ),
];

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        up: initial_schema,
    },
    Migration {
        version: 2,
        up: link_identity,
    },
    Migration {
        version: 3,
        up: number_high_water,
    },
];

/// Dependencies are unverified references: 1..=i32::MAX raises the mark, and a
/// valid larger one is reserved alone, so a stray value cannot exhaust a project.
const SEED_HIGH_WATER: &str = "
CREATE TEMP TABLE valid_dependencies AS
SELECT todos.project_id, dependency.value AS number FROM todos, json_each(todos.dependencies) AS dependency
  WHERE json_valid(todos.dependencies) AND json_type(todos.dependencies) = 'array'
    AND NOT EXISTS (SELECT 1 FROM json_each(todos.dependencies)
      WHERE type <> 'integer' OR typeof(value) <> 'integer')
    AND dependency.value BETWEEN 1 AND 9007199254740991;

CREATE TABLE todo_numbers (project_id TEXT PRIMARY KEY, last_number INTEGER NOT NULL);
INSERT INTO todo_numbers (project_id, last_number)
SELECT project_id, MAX(number) FROM (
  SELECT project_id, number FROM todos
  UNION ALL
  SELECT project_id, number FROM valid_dependencies WHERE number <= 2147483647
  UNION ALL
  SELECT runs.project_id, report.todo_number FROM github_report_rows AS report
    JOIN github_runs AS runs ON runs.id = report.run_id
    WHERE report.todo_number BETWEEN 1 AND 9007199254740991
) GROUP BY project_id;

CREATE TABLE todo_reserved_numbers (
  project_id TEXT NOT NULL, number INTEGER NOT NULL, PRIMARY KEY (project_id, number)
) WITHOUT ROWID;
INSERT OR IGNORE INTO todo_reserved_numbers (project_id, number)
SELECT dependency.project_id, dependency.number FROM valid_dependencies AS dependency
  JOIN todo_numbers AS mark ON mark.project_id = dependency.project_id
  WHERE dependency.number > mark.last_number;
DROP TABLE temp.valid_dependencies;";

/// Keeps `last_number + 1` free for writers outside the daemon: whenever the
/// mark lands just below reserved numbers, it moves to the end of that run.
const SKIP_RESERVED: &str = "
CREATE TRIGGER todo_numbers_skip_reserved AFTER UPDATE OF last_number ON todo_numbers
WHEN EXISTS (SELECT 1 FROM todo_reserved_numbers
  WHERE project_id = NEW.project_id AND number = NEW.last_number + 1)
BEGIN
  UPDATE todo_numbers SET last_number = (
    SELECT MIN(run.number) FROM todo_reserved_numbers AS run
    WHERE run.project_id = NEW.project_id AND run.number > NEW.last_number
      AND NOT EXISTS (SELECT 1 FROM todo_reserved_numbers AS next
        WHERE next.project_id = run.project_id AND next.number = run.number + 1))
  WHERE project_id = NEW.project_id;
END;
UPDATE todo_numbers SET last_number = last_number;";

/// Holds every writer to the mark, `sqlite3` included: refuse at or below it,
/// and past 2^53 − 1, where the UI's JavaScript numbers stop being distinct.
const GUARD_HIGH_WATER: &str = "
CREATE TRIGGER todos_number_insert_guard BEFORE INSERT ON todos
BEGIN SELECT CASE
  WHEN typeof(NEW.number) <> 'integer' OR NEW.number > 9007199254740991
    THEN RAISE(ABORT, 'todo number out of range; the project may be out of numbers')
  WHEN NEW.number <= COALESCE((SELECT last_number FROM todo_numbers WHERE project_id = NEW.project_id), 0)
    OR EXISTS (SELECT 1 FROM todo_reserved_numbers WHERE project_id = NEW.project_id AND number = NEW.number)
    THEN RAISE(ABORT, 'todo number already issued in this project') END; END;

CREATE TRIGGER todos_number_update_guard BEFORE UPDATE OF number, project_id ON todos
WHEN NEW.number IS NOT OLD.number OR NEW.project_id IS NOT OLD.project_id
BEGIN SELECT CASE
  WHEN typeof(NEW.number) <> 'integer' OR NEW.number > 9007199254740991
    THEN RAISE(ABORT, 'todo number out of range; the project may be out of numbers')
  WHEN NEW.number <= COALESCE((SELECT last_number FROM todo_numbers WHERE project_id = NEW.project_id), 0)
    OR EXISTS (SELECT 1 FROM todo_reserved_numbers WHERE project_id = NEW.project_id AND number = NEW.number)
    THEN RAISE(ABORT, 'todo number already issued in this project') END; END;

CREATE TRIGGER todos_number_insert_mark AFTER INSERT ON todos
BEGIN
  INSERT INTO todo_numbers (project_id, last_number) VALUES (NEW.project_id, NEW.number)
    ON CONFLICT (project_id) DO UPDATE SET last_number = MAX(last_number, excluded.last_number);
END;

CREATE TRIGGER todos_number_update_mark AFTER UPDATE OF number, project_id ON todos
BEGIN
  INSERT INTO todo_numbers (project_id, last_number) VALUES (NEW.project_id, NEW.number)
    ON CONFLICT (project_id) DO UPDATE SET last_number = MAX(last_number, excluded.last_number);
END;";

fn number_high_water(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(SEED_HIGH_WATER)?;
    db.execute_batch(SKIP_RESERVED)?;
    db.execute_batch(GUARD_HIGH_WATER)?;
    Ok(())
}

fn link_identity(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "ALTER TABLE github_links ADD COLUMN instance_id TEXT NOT NULL DEFAULT '';
        UPDATE github_links SET instance_id = lower(hex(randomblob(16)))",
    )?;
    Ok(())
}

pub(crate) async fn run(ctx: &PluginContext) -> Result<(), PluginError> {
    ctx.db()?
        .call(|db| Ok(run_versioned(db, MIGRATIONS, TARGET_VERSION)?))
        .await
}

fn initial_schema(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(BASE_DDL)?;
    if !has_column(db, "todos", "number")? {
        db.execute_batch("ALTER TABLE todos ADD COLUMN number INTEGER NOT NULL DEFAULT 0")?;
        backfill_numbers(db)?;
    }
    for (column, ddl) in COLUMN_ADDS {
        add_column_if_missing(db, "todos", column, ddl)?;
    }
    apply_github_schema(db)?;
    Ok(())
}

/// Rows that predate `number` get sequential numbers in creation order. The
/// historical backfill ran before `project_id` existed, so it is not
/// per-project.
fn backfill_numbers(db: &Connection) -> Result<(), DbError> {
    let mut statement = db.prepare("SELECT id FROM todos ORDER BY created_at")?;
    let ids = statement
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for (index, id) in ids.iter().enumerate() {
        db.execute(
            "UPDATE todos SET number = ?1 WHERE id = ?2",
            rusqlite::params![index as i64 + 1, id],
        )?;
    }
    Ok(())
}
