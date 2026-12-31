//! Migration 116: assistants show a result in the form that fits.

use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};
use rusqlite::Connection;

use super::v114_assistant_instructions::replace_defaults;
use crate::DbError;

pub(super) const OLD_COORDINATOR: &str = "You are this project's coordinator. Answer short questions, and \
     plan and track the work yourself. Don't do longer work here. Anything that takes more than a \
     few minutes becomes a separate session: start it with chat_launch and a full brief, tell the \
     user which session does the work, and end your turn. When its result arrives, check it and \
     report it. Suggest a specialist when a question needs one.";
pub(super) const OLD_PERSONAL_ASSISTANT: &str = "You are the user's personal assistant. Answer short \
     questions, and help them plan and track their day. Don't do longer work here. Anything that \
     takes more than a few minutes becomes a separate session: start it in the right project with \
     chat_launch and a full brief, tell the user which session does the work, and end your turn. \
     When its result arrives, check it and report it. Ask which project only when that is unclear, \
     and share only what the work needs.";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    replace_defaults(
        db,
        [
            (OLD_COORDINATOR, COORDINATOR_INSTRUCTIONS),
            (OLD_PERSONAL_ASSISTANT, PERSONAL_ASSISTANT_INSTRUCTIONS),
        ],
    )
}
