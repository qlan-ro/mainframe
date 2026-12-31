//! Migration 114: assistants hand longer work to a session.

use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};
use rusqlite::Connection;

use crate::DbError;

const OLD_COORDINATOR: &str = "You are this project's coordinator. Help the user plan \
     and track the project's work, answer directly when you can, and suggest which specialist \
     to ask when a question needs one.";
const OLD_PERSONAL_ASSISTANT: &str = "Help the user organize their day. Ask which project they \
     mean before handing off work. Only share the question they chose to send.";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    replace_defaults(
        db,
        [
            (OLD_COORDINATOR, COORDINATOR_INSTRUCTIONS),
            (OLD_PERSONAL_ASSISTANT, PERSONAL_ASSISTANT_INSTRUCTIONS),
        ],
    )
}

/// Each row holds a copy of the default. Only an exact copy changes: anything else is the person's own.
pub(super) fn replace_defaults(db: &Connection, texts: [(&str, &str); 2]) -> Result<(), DbError> {
    for (old, new) in texts {
        db.execute(
            "UPDATE project_bots SET instructions = ?2 WHERE coordinator = 1 AND instructions = ?1",
            [old, new],
        )?;
    }
    Ok(())
}
