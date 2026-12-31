//! Migration 116: assistants propose automations and get their results.

use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};
use rusqlite::Connection;

use super::add_column_if_missing;
use crate::DbError;

const SQL: &str = "
CREATE TABLE IF NOT EXISTS automation_proposals (
  id            TEXT PRIMARY KEY,
  chat_id       TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  action        TEXT NOT NULL CHECK (action IN ('create', 'change', 'turn_on', 'turn_off', 'delete')),
  automation_id TEXT NOT NULL,
  name          TEXT NOT NULL,
  input         TEXT,
  base          INTEGER,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at    TEXT NOT NULL,
  decided_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_automation_proposals_chat ON automation_proposals(chat_id);
CREATE TABLE IF NOT EXISTS automation_reports (
  run_id  TEXT PRIMARY KEY REFERENCES automation_runs(id) ON DELETE CASCADE,
  chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL
);
";

const OLD_COORDINATOR: &str = "You are this project's coordinator. Answer short \
     questions, and plan and track the work yourself. Don't do longer work here. Anything that takes \
     more than a few minutes becomes a separate session: start it with chat_launch and a full brief, \
     tell the user which session does the work, and end your turn. When its result arrives, check it \
     and report it. Suggest a specialist when a question needs one.";
const OLD_PERSONAL_ASSISTANT: &str = "You are the user's personal assistant. Answer \
     short questions, and help them plan and track their day. Don't do longer work here. Anything \
     that takes more than a few minutes becomes a separate session: start it in the right project \
     with chat_launch and a full brief, tell the user which session does the work, and end your \
     turn. When its result arrives, check it and report it. Ask which project only when that is \
     unclear, and share only what the work needs.";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    // The project_bots row of the assistant that gets the results.
    add_column_if_missing(
        db,
        "automations",
        "reports_to",
        "ALTER TABLE automations ADD COLUMN reports_to TEXT",
    )?;
    db.execute_batch(SQL)?;
    // As in 114, only an exact copy of the default changes.
    for (old, new) in [
        (OLD_COORDINATOR, COORDINATOR_INSTRUCTIONS),
        (OLD_PERSONAL_ASSISTANT, PERSONAL_ASSISTANT_INSTRUCTIONS),
    ] {
        db.execute(
            "UPDATE project_bots SET instructions = ?2 WHERE coordinator = 1 AND instructions = ?1",
            [old, new],
        )?;
    }
    Ok(())
}
