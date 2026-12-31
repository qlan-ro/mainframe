//! Migration 113: a chat another chat started owes it reports.
//!
//! They live in `delegated_tasks` under the role `session`, one row per report, so a chat can have
//! several. Its `UNIQUE` on `child_chat_id` goes, and SQLite drops one only with the table. An index
//! keeps it for real tasks.

use rusqlite::Connection;

use crate::DbError;

const SQL: &str = "
DROP TRIGGER IF EXISTS trg_chats_delete_delegated_tasks;
CREATE TABLE tasks_with_reports (
  id                TEXT PRIMARY KEY,
  parent_chat_id    TEXT NOT NULL,
  child_chat_id     TEXT NOT NULL,
  client_request_id TEXT,
  title             TEXT,
  role              TEXT NOT NULL DEFAULT 'general',
  status            TEXT NOT NULL,
  depth             INTEGER NOT NULL,
  summary           TEXT,
  error             TEXT,
  cancel_reason     TEXT,
  delivery          TEXT NOT NULL DEFAULT 'pending',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  completed_at      TEXT,
  steer_input_id    TEXT,
  effort            TEXT
);
INSERT INTO tasks_with_reports
SELECT id, parent_chat_id, child_chat_id, client_request_id, title, role, status, depth, summary,
       error, cancel_reason, delivery, created_at, updated_at, completed_at, steer_input_id, effort
FROM delegated_tasks;
DROP TABLE delegated_tasks;
ALTER TABLE tasks_with_reports RENAME TO delegated_tasks;

CREATE INDEX idx_delegated_tasks_parent ON delegated_tasks(parent_chat_id);
CREATE INDEX idx_delegated_tasks_child ON delegated_tasks(child_chat_id);
CREATE UNIQUE INDEX idx_delegated_tasks_task ON delegated_tasks(child_chat_id)
  WHERE role <> 'session';
CREATE UNIQUE INDEX idx_delegated_tasks_request
  ON delegated_tasks(parent_chat_id, client_request_id) WHERE client_request_id IS NOT NULL;
CREATE TRIGGER trg_chats_delete_delegated_tasks AFTER DELETE ON chats
BEGIN
  DELETE FROM delegated_tasks WHERE parent_chat_id = old.id OR child_chat_id = old.id;
END;
";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(SQL)?;
    Ok(())
}
