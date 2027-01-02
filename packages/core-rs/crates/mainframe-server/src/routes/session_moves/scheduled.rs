//! The timers a chat's agent set. They live in the source's provider session,
//! so a move ends them, and the review says so.

use crate::ctx::AppCtx;
use mainframe_chat::scheduled_work::pending;
use mainframe_types::time::now_ms;

/// The titles of the timers that end with the move of chat `id`, its side chat's
/// included. A conversation that can't be read names none.
pub(super) async fn of(ctx: &AppCtx, id: &str) -> Vec<String> {
    let mut titles = of_chat(ctx, id).await;
    if let Some(side_chat_id) = ctx.chat.chat_manager.side_chat_of(id) {
        // A side chat starts as a copy of its parent, whose timers it repeats.
        let own = of_chat(ctx, &side_chat_id).await.into_iter();
        let own: Vec<String> = own.filter(|title| !titles.contains(title)).collect();
        titles.extend(own);
    }
    titles
}

async fn of_chat(ctx: &AppCtx, id: &str) -> Vec<String> {
    match ctx.chat.chat_manager.try_get_messages(id, false).await {
        Ok(messages) => pending(&messages, now_ms()),
        Err(error) => {
            tracing::warn!(chat_id = id, ?error, "reading scheduled work failed");
            Vec::new()
        }
    }
}
