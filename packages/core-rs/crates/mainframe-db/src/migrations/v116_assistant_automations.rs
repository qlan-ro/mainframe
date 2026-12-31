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
  before        TEXT,
  base          INTEGER,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at    TEXT NOT NULL,
  decided_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_automation_proposals_chat ON automation_proposals(chat_id);
CREATE TABLE IF NOT EXISTS automation_reports (
  run_id        TEXT PRIMARY KEY,
  automation_id TEXT NOT NULL,
  name          TEXT NOT NULL,
  chat_id       TEXT REFERENCES chats(id) ON DELETE CASCADE,
  nothing_new   INTEGER NOT NULL,
  at            INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_automation_reports_chat ON automation_reports(chat_id);
";

/// What the default instructions gained. An exact copy of the text before it gets it too.
const ADDED: &str = "\n\nWhen the user wants something done regularly or at a set time, or keeps \
     asking for the same check, offer an automation with automation_propose. They confirm it on a \
     card, and each result comes back here for you to present.";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    // The project_bots row of the assistant that gets the results.
    add_column_if_missing(
        db,
        "automations",
        "reports_to",
        "ALTER TABLE automations ADD COLUMN reports_to TEXT",
    )?;
    db.execute_batch(SQL)?;
    for new in [COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS] {
        let Some(old) = new.strip_suffix(ADDED) else {
            continue;
        };
        db.execute(
            "UPDATE project_bots SET instructions = ?2 WHERE coordinator = 1 AND instructions = ?1",
            [old, new],
        )?;
    }
    Ok(())
}
