//! Migration 117: assistants propose automations and get their results.

use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};
use rusqlite::Connection;

use super::add_column_if_missing;
use super::v114_assistant_instructions::replace_defaults;
use super::v116_assistant_results::{OLD_COORDINATOR, OLD_PERSONAL_ASSISTANT};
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

/// What 116 added to both texts.
pub(super) const RESULTS: &str = "\n\n\
     When you have result_show, use it for a result that says more than words: before and after \
     pictures for a UI change, findings for a review or an audit, a chart for numbers over time. \
     Answer in plain text when a sentence is enough. A UI change needs a screenshot before and one \
     after, taken the same way and saved uncommitted in the working folder, not in a temporary \
     folder outside it. Do so when you make the change yourself, and ask for it and for the paths in \
     a brief.";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    // The project_bots row of the assistant that gets the results.
    add_column_if_missing(
        db,
        "automations",
        "reports_to",
        "ALTER TABLE automations ADD COLUMN reports_to TEXT",
    )?;
    db.execute_batch(SQL)?;
    replace_defaults(
        db,
        [
            (
                &format!("{OLD_COORDINATOR}{RESULTS}"),
                COORDINATOR_INSTRUCTIONS,
            ),
            (
                &format!("{OLD_PERSONAL_ASSISTANT}{RESULTS}"),
                PERSONAL_ASSISTANT_INSTRUCTIONS,
            ),
        ],
    )
}
