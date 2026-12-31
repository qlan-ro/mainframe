//! Which chats can leave this worker. The move itself and an agent's
//! suggestion to move share these refusals, so no suggestion waits that the
//! user could never confirm.

use crate::db::Db;
use mainframe_db::{DatabaseManager, DbError, session_moves, shared_bots};
use mainframe_orchestration::ports::BotKind;
use mainframe_types::chat::{Chat, ChatStatus};

const BOT: &str = "Bot chats stay on their worker.";

pub(crate) fn bot_kind(db: &DatabaseManager, chat_id: &str) -> Result<Option<BotKind>, DbError> {
    if shared_bots::turn_instructions(db.connection(), chat_id)?.is_some() {
        return Ok(Some(BotKind::Shared));
    }
    let private = db.project_bots.turn_instructions(chat_id)?;
    Ok(private.map(|turn| match turn.personal {
        Some(_) => BotKind::Assistant,
        None => BotKind::Private,
    }))
}

/// Why `chat` cannot move, or `None` when it can.
pub(crate) async fn refusal(db: &Db, chat: &Chat) -> Result<Option<&'static str>, DbError> {
    let id = chat.id.clone();
    let (bot, moved) = db
        .call(move |db| {
            let conn = db.connection();
            Ok((
                bot_kind(db, &id)?.is_some(),
                session_moves::get(conn, &id)?.is_some(),
            ))
        })
        .await?;
    Ok(if bot {
        Some(BOT)
    } else if let Some(reason) = unsupported(chat) {
        Some(reason)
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
    {
        return Some("Only a private coding session can move.");
    }
    let delegation = chat.orchestration.delegation.as_ref();
    if delegation.is_some_and(|task| !task.status.is_terminal()) {
        return Some("This sub-agent hasn’t finished. Move its session once it has.");
    }
    let has_inputs = chat.input_folders.as_ref().is_some_and(|i| !i.is_empty());
    has_inputs.then_some(
        "Sessions with additional folders cannot move yet. Start a new session on the other worker instead.",
    )
}
