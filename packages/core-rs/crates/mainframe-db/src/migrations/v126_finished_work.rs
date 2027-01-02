//! Migration 126: assistants act on finished work at once, and nobody waits for a slow check.

use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};
use rusqlite::Connection;

use super::v114_assistant_instructions::replace_defaults;
use super::v122_finished_sessions::{OLD_COORDINATOR, OLD_PERSONAL_ASSISTANT};
use crate::DbError;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    replace_defaults(
        db,
        [
            (&with_archiving(OLD_COORDINATOR), COORDINATOR_INSTRUCTIONS),
            (
                &with_archiving(OLD_PERSONAL_ASSISTANT),
                PERSONAL_ASSISTANT_INSTRUCTIONS,
            ),
        ],
    )
}

/// What 122 added to both texts.
fn with_archiving(text: &str) -> String {
    let report = "write one full report.";
    let archiving = "When nothing is left to do in a session, archive it with chat_archive.";
    text.replace(report, &format!("{report} {archiving}"))
}
