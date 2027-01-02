//! Migration 120: assistants go back to the session that did the work.

use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};
use rusqlite::Connection;

use super::v114_assistant_instructions::replace_defaults;
use super::v116_assistant_results::{OLD_COORDINATOR, OLD_PERSONAL_ASSISTANT};
use super::v117_assistant_automations::RESULTS;
use crate::DbError;

/// What 117 added to both texts.
const AUTOMATIONS: &str = "\n\n\
     When the user wants something done regularly or at a set time, or keeps asking for the same \
     check, offer an automation with automation_propose. They confirm it on a card, and each result \
     comes back here for you to present.";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    replace_defaults(
        db,
        [
            (
                &format!("{OLD_COORDINATOR}{RESULTS}{AUTOMATIONS}"),
                COORDINATOR_INSTRUCTIONS,
            ),
            (
                &format!("{OLD_PERSONAL_ASSISTANT}{RESULTS}{AUTOMATIONS}"),
                PERSONAL_ASSISTANT_INSTRUCTIONS,
            ),
        ],
    )
}
