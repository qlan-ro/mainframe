//! A bot's chats: the one direct conversation it keeps, and the
//! separate chat each consult request runs in.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::post;
use serde::Deserialize;

use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use mainframe_types::project_bots::ProjectBot;

use super::project_bots::{adapter_or_default, require_bot, scratch_folder};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

#[path = "project_bot_consults.rs"]
mod consults;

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
    Ok((
        adapter_or_default(ctx, picked).await?,
        model.or_else(|| bot.model.clone()),
    ))
}

/// A chat where `bot` belongs. Every chat of a bot without a project works in the bot's one folder.
fn new_chat(
    ctx: &AppCtx,
    bot: &ProjectBot,
    (adapter_id, model): (String, Option<String>),
) -> NewChat {
    let own_folder = works_in_own_folder(bot).then(|| scratch_folder(ctx, &bot.id));
    NewChat {
        project_id: bot.project_id.clone(),
        adapter_id,
        model,
        scratch_path: own_folder,
        ..NewChat::default()
    }
}

fn works_in_own_folder(bot: &ProjectBot) -> bool {
    bot.project_id == NO_PROJECT_ID && !bot.coordinator
}

/// `new_chat` under the provider's defaults, titled `title`.
async fn create_chat(ctx: &AppCtx, new_chat: NewChat, title: &str) -> Result<Chat, ApiError> {
    let manager = &ctx.chat.chat_manager;
    let (worktree, branch) = (new_chat.worktree_path.clone(), new_chat.branch_name.clone());
    let chat = manager
        .create_chat_with_defaults(new_chat, worktree.as_deref(), branch.as_deref())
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
    let chat = open_conversation(&ctx, &bot, body.adapter_id, body.model).await?;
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
    let chat = create_chat(ctx, new_chat(ctx, bot, provider), &bot.name).await?;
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
        .route(
            "/api/projects/{project_id}/bots/{bot_id}/conversation",
            post(conversation),
        )
        .merge(consults::router())
}
