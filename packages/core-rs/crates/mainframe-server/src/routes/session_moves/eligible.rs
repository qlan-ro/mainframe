//! Which chats can leave this worker. The move itself and an agent's
//! suggestion to move share these refusals, so no suggestion waits that the
//! user could never confirm.

use crate::db::Db;
use mainframe_db::{DatabaseManager, DbError, branch_sources, session_moves, shared_bots};
use mainframe_types::chat::{Chat, ChatStatus};

const BOT: &str = "Bot conversations stay on their worker.";

pub(crate) fn is_bot(db: &DatabaseManager, chat_id: &str) -> Result<bool, DbError> {
    Ok(db.project_bots.turn_instructions(chat_id)?.is_some()
        || shared_bots::turn_instructions(db.connection(), chat_id)?.is_some())
}

/// Why `chat` cannot move, or `None` when it can.
pub(crate) async fn refusal(db: &Db, chat: &Chat) -> Result<Option<&'static str>, DbError> {
    let id = chat.id.clone();
    let (bot, shared, moved) = db
        .call(move |db| {
            let conn = db.connection();
            Ok((
                is_bot(db, &id)?,
                branch_sources::active(conn, &id)?,
                session_moves::get(conn, &id)?.is_some(),
            ))
        })
        .await?;
    Ok(if bot {
        Some(BOT)
    } else if let Some(reason) = unsupported(chat) {
        Some(reason)
    } else if shared {
        Some("Stop sharing before moving this session.")
    } else if moved {
        Some("This session already moved.")
    } else {
        None
    })
}

fn unsupported(chat: &Chat) -> Option<&'static str> {
    if chat.no_project
        || chat.temporary
        || chat.automation_run_id.is_some()
        || chat.status == ChatStatus::Archived
        || chat.parent_chat_id.as_ref().is_some_and(Option::is_some)
        || chat.orchestration.created_by_chat_id.is_some()
        || chat.orchestration.delegation.is_some()
    {
        return Some("Only a private coding session can move.");
    }
    let has_inputs = chat.input_folders.as_ref().is_some_and(|i| !i.is_empty());
    has_inputs.then_some(
        "Sessions with additional folders cannot move yet. Start a new session on the other worker instead.",
    )
}
