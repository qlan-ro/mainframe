//! Short texts the chat's small model writes from the session. Nothing stored as a credential goes
//! into a prompt or comes out of an answer.

use mainframe_chat::chat_manager::AskedBy;

use crate::ctx::AppCtx;

/// `None` when nothing was written, for whatever reason: the caller then offers the plain way.
pub(crate) async fn write(
    ctx: &AppCtx,
    chat_id: &str,
    asked_by: AskedBy,
    session_bytes: u64,
    prompt: impl FnOnce(&str) -> String,
) -> Option<String> {
    let chats = &ctx.chat.chat_manager;
    if !chats.may_write(asked_by).await {
        return None;
    }
    let mask = match &ctx.services.credentials {
        Some(credentials) => match credentials.mask().await {
            Ok(mask) => Some(mask),
            Err(error) => {
                tracing::warn!(chat_id, %error, "nothing is written: a stored credential could not be read, so it could slip into the text");
                return None;
            }
        },
        None => None,
    };
    let session = chats.session_digest(chat_id, session_bytes).await?;
    let mut prompt = prompt(&session);
    if let Some(mask) = &mask {
        prompt = mask.text(&prompt);
    }
    let written = chats.write_for_chat(chat_id, &prompt).await?;
    let leaks = mask.is_some_and(|mask| mask.is_in(&written));
    (!leaks).then_some(written)
}
