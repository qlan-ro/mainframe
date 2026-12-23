//! A bot's chats: the one direct conversation it keeps per project, and the
//! separate chat each consult request runs in.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, post};
use serde::Deserialize;

use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use mainframe_types::project_bots::ProjectBot;

use super::project_bots::{require_adapter, require_bot};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

#[path = "project_bot_consults.rs"]
mod consults;
#[path = "assistant_handoffs.rs"]
mod handoffs;
const FALLBACK_ADAPTER: &str = "claude";

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ConversationBody {
    adapter_id: Option<String>,
    model: Option<String>,
}

/// The provider and model a new chat of `bot` uses: the caller's, then the
/// bot's, then the configured default provider.
pub(super) async fn provider(
    ctx: &AppCtx,
    bot: &ProjectBot,
    adapter_id: Option<String>,
    model: Option<String>,
) -> Result<(String, Option<String>), ApiError> {
    let picked = adapter_id.or_else(|| bot.adapter_id.clone());
    let adapter_id = match picked.filter(|id| !id.is_empty()) {
        Some(id) => id,
        None => ctx
            .core
            .db
            .call(|db| db.settings.get("general", "defaultAdapterId"))
            .await?
            .unwrap_or_else(|| FALLBACK_ADAPTER.to_owned()),
    };
    require_adapter(ctx, &adapter_id)?;
    Ok((adapter_id, model.or_else(|| bot.model.clone())))
}

/// A project-root chat under the provider's defaults, titled `title`.
async fn create_chat(
    ctx: &AppCtx,
    project_id: &str,
    (adapter_id, model): (String, Option<String>),
    title: &str,
) -> Result<Chat, ApiError> {
    let new_chat = NewChat {
        project_id: project_id.to_owned(),
        adapter_id,
        model,
        ..NewChat::default()
    };
    let manager = &ctx.chat.chat_manager;
    let chat = manager
        .create_chat_with_defaults(new_chat, None, None)
        .await
        .map_err(|error| ApiError::from_domain(&error))?;
    if let Err(error) = manager.rename_chat(&chat.id, title) {
        tracing::warn!(chat_id = chat.id, %error, "naming a bot chat failed");
    }
    current(ctx, &chat.id)
}

fn current(ctx: &AppCtx, chat_id: &str) -> Result<Chat, ApiError> {
    ctx.chat
        .chat_manager
        .get_chat(chat_id)
        .ok_or_else(ApiError::chat_not_found)
}

async fn conversation(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, bot_id)): Path<(String, String)>,
    body: RequestJson<ConversationBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let _opening = lock_conversation(&ctx, &bot_id).await;
    let bot = require_bot(&ctx, &project_id, &bot_id).await?;
    let chat = open_conversation(&ctx, &project_id, &bot, body.adapter_id, body.model).await?;
    Ok(ok(chat))
}

async fn assistant_directory(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let directory = ctx
        .core
        .db
        .call(|db| db.project_bots.directory(NO_PROJECT_ID))
        .await?;
    Ok(ok(directory))
}

async fn assistant_conversation(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: RequestJson<ConversationBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let _opening = lock_conversation(&ctx, &id).await;
    let bot = ctx
        .core
        .db
        .call(move |db| db.project_bots.get(NO_PROJECT_ID, &id))
        .await?
        .filter(|bot| bot.coordinator)
        .ok_or_else(|| ApiError::NotFound("Assistant not found".into()))?;
    let chat = open_conversation(&ctx, NO_PROJECT_ID, &bot, body.adapter_id, body.model).await?;
    Ok(ok(chat))
}

/// Held while a bot's one conversation opens or the bot is removed.
pub(super) async fn lock_conversation(
    ctx: &AppCtx,
    bot_id: &str,
) -> tokio::sync::OwnedMutexGuard<()> {
    ctx.chat.bot_locks.acquire(&format!("bot:{bot_id}")).await
}

/// The bot's live conversation, or a new one. The caller holds
/// [`lock_conversation`].
pub(super) async fn open_conversation(
    ctx: &AppCtx,
    project_id: &str,
    bot: &ProjectBot,
    adapter_id: Option<String>,
    model: Option<String>,
) -> Result<Chat, ApiError> {
    let id = bot.id.clone();
    let live = ctx
        .core
        .db
        .call(move |db| db.project_bots.live_conversation(&id))
        .await?;
    if let Some(chat_id) = live {
        return current(ctx, &chat_id);
    }
    let provider = provider(ctx, bot, adapter_id, model).await?;
    let chat = create_chat(ctx, project_id, provider, &bot.name).await?;
    let (id, chat_id) = (bot.id.clone(), chat.id.clone());
    let bound = ctx
        .core
        .db
        .call(move |db| db.project_bots.bind_conversation(&id, &chat_id))
        .await?;
    if bound == chat.id {
        return Ok(chat);
    }
    ctx.chat.chat_manager.archive_chat(&chat.id, false).await;
    current(ctx, &bound)
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/my-work", get(assistant_directory))
        .route(
            "/api/my-work/{id}/conversation",
            post(assistant_conversation),
        )
        .route(
            "/api/projects/{project_id}/bots/{bot_id}/conversation",
            post(conversation),
        )
        .merge(consults::router())
        .merge(handoffs::router())
}
