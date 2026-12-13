//! A chat's tuning partial, persisted and mirrored onto its cached chat. The
//! REST tuning routes and ACP's `session/set_config_option` both write
//! through here, then re-apply the resolved tuning to the live session.

use mainframe_db::DbError;
use mainframe_types::chat_patch::ChatPatch;

use crate::ctx::AppCtx;

/// Only present fields are written.
pub(crate) async fn persist(ctx: &AppCtx, chat_id: &str, update: ChatPatch) -> Result<(), DbError> {
    let (id, partial) = (chat_id.to_string(), update.clone());
    ctx.core
        .db
        .call(move |db| db.chats.update(&id, &update))
        .await?;
    ctx.chat.chat_manager.sync_chat_fields(chat_id, partial);
    Ok(())
}
