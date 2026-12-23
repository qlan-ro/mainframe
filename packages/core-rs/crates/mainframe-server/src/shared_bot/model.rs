//! A bot's model can change after its conversation started. The next turn runs on the new one.
use mainframe_services::settings::normalize_saved_default_model;

use super::access::Access;
use crate::ctx::AppCtx;
use crate::respond::ApiError;

/// What the providers call their own default.
const PROVIDER_DEFAULT: &str = "default";

async fn wanted(ctx: &AppCtx, access: &Access) -> Result<String, ApiError> {
    if let Some(model) = normalize_saved_default_model(access.bot.model.as_deref()) {
        return Ok(model);
    }
    let key = format!("{}.defaultModel", access.bot.adapter_id);
    let saved = ctx
        .core
        .db
        .call(move |db| db.settings.get("provider", &key));
    let saved = normalize_saved_default_model(saved.await?.as_deref());
    Ok(saved.unwrap_or_else(|| PROVIDER_DEFAULT.to_owned()))
}

pub(super) async fn follow(ctx: &AppCtx, access: &Access, chat_id: &str) -> Result<(), ApiError> {
    let manager = &ctx.chat.chat_manager;
    // A busy conversation refuses the message anyway.
    if manager.is_chat_working(chat_id) {
        return Ok(());
    }
    let wanted = wanted(ctx, access).await?;
    let current = manager.get_chat(chat_id).and_then(|chat| chat.model);
    if current.as_deref().unwrap_or(PROVIDER_DEFAULT) == wanted {
        return Ok(());
    }
    let model = Some(wanted);
    manager
        .update_chat_config(chat_id, None, model, None, None)
        .await
        .map_err(|error| {
            tracing::warn!(chat_id, %error, "switching a shared bot's model failed");
            ApiError::Unavailable("Couldn’t switch this bot to its new model. Try again.".into())
        })
}
