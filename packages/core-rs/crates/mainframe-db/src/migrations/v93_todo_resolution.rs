use crate::DbError;
use crate::migrate::add_column_if_missing;
use rusqlite::Connection;

/// The triggers hold for every writer, `sqlite3` included: tools write
/// `status` and `type` alone, and know nothing of the reason.
/// A reason written as a type is the newest word on it, and one the task had
/// since it was open gives way to the reason it closes with.
const REASONS: &str = "
UPDATE todos SET resolution = type, type = 'feature'
  WHERE status = 'done' AND type IN ('wont_fix', 'duplicate', 'invalid');

CREATE TRIGGER IF NOT EXISTS todos_reason_insert AFTER INSERT ON todos
WHEN NEW.status = 'done' AND NEW.type IN ('wont_fix', 'duplicate', 'invalid')
BEGIN
  UPDATE todos SET resolution = COALESCE(NEW.resolution, NEW.type), type = 'feature' WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS todos_reason_update AFTER UPDATE OF status, type ON todos
WHEN NEW.status = 'done' AND NEW.type IN ('wont_fix', 'duplicate', 'invalid')
BEGIN
  UPDATE todos SET type = 'feature', resolution =
    CASE WHEN NEW.type = OLD.type THEN COALESCE(NEW.resolution, NEW.type) ELSE NEW.type END
    WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS todos_reopened AFTER UPDATE OF status ON todos
WHEN NEW.status IN ('open', 'in_progress') AND NEW.resolution IS NOT NULL
BEGIN
  UPDATE todos SET resolution = NULL WHERE id = NEW.id;
END;

CREATE UNIQUE INDEX IF NOT EXISTS todos_request ON todos (project_id, request_id)
  WHERE request_id IS NOT NULL;";

/// Why a task closed without being completed, which used to be a type. An open
/// task keeps such a type until it closes. `request_id` recognises a repeated create.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    for (table, column) in [
        ("todos", "resolution"),
        ("todos", "request_id"),
        ("github_pairs", "base_reason"),
    ] {
        let ddl = format!("ALTER TABLE {table} ADD COLUMN {column} TEXT");
        add_column_if_missing(db, table, column, &ddl)?;
    }
    Ok(db.execute_batch(REASONS)?)
}
