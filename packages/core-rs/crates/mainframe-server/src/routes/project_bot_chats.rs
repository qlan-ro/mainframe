//! A bot's chats: the one direct conversation it keeps per project, and the
//! separate chat each consult request runs in.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use serde::Deserialize;
use serde_json::json;

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_db::ConsultReservation;
use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use mainframe_types::content::LeafContent;
use mainframe_types::project_bots::ProjectBot;

use super::project_bots::{check_text, require_adapter, require_bot};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const MAX_REQUEST_ID: usize = 200;
const FALLBACK_ADAPTER: &str = "claude";

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ConversationBody {
    adapter_id: Option<String>,
    model: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConsultBody {
    request_id: String,
    question: String,
}

/// The provider and model a new chat of `bot` uses: the caller's, then the
/// bot's, then the configured default provider.
async fn provider(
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
    let bot = require_bot(&ctx, &project_id, &bot_id).await?;
    open_conversation(&ctx, &project_id, bot, body).await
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
    let bot = ctx
        .core
        .db
        .call(move |db| db.project_bots.get(NO_PROJECT_ID, &id))
        .await?
        .filter(|bot| bot.coordinator)
        .ok_or_else(|| ApiError::NotFound("Assistant not found".into()))?;
    open_conversation(&ctx, NO_PROJECT_ID, bot, body.0?).await
}

async fn open_conversation(
    ctx: &AppCtx,
    project_id: &str,
    bot: ProjectBot,
    body: ConversationBody,
) -> Result<Response, ApiError> {
    let bot_id = bot.id.clone();
    let _opening = ctx.chat.bot_locks.acquire(&format!("bot:{bot_id}")).await;
    let id = bot_id.clone();
    let live = ctx
        .core
        .db
        .call(move |db| db.project_bots.live_conversation(&id))
        .await?;
    if let Some(chat_id) = live {
        return Ok(ok(current(ctx, &chat_id)?));
    }
    let provider = provider(ctx, &bot, body.adapter_id, body.model).await?;
    let chat = create_chat(ctx, project_id, provider, &bot.name).await?;
    let (id, chat_id) = (bot_id, chat.id.clone());
    let bound = ctx
        .core
        .db
        .call(move |db| db.project_bots.bind_conversation(&id, &chat_id))
        .await?;
    if bound == chat.id {
        return Ok(ok(chat));
    }
    ctx.chat.chat_manager.archive_chat(&chat.id, false).await;
    Ok(ok(current(ctx, &bound)?))
}

fn check_consult(body: &ConsultBody, bot: &ProjectBot) -> Result<(), ApiError> {
    let bad = |message: &str| ApiError::new(StatusCode::BAD_REQUEST, message);
    if bot.coordinator {
        return Err(bad("Only a specialist can be consulted"));
    }
    let id = body.request_id.as_str();
    if id.trim().is_empty() || id.len() > MAX_REQUEST_ID {
        return Err(bad("A consult needs a requestId of 1 to 200 characters"));
    }
    if body.question.trim().is_empty() {
        return Err(bad("A consult needs a question"));
    }
    check_text(&body.question, "question")
}

async fn consult(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, bot_id)): Path<(String, String)>,
    body: RequestJson<ConsultBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let bot = require_bot(&ctx, &project_id, &bot_id).await?;
    check_consult(&body, &bot)?;
    let ConsultBody {
        request_id,
        question,
    } = body;
    let key = format!("consult:{bot_id}:{request_id}");
    let _consulting = ctx.chat.bot_locks.acquire(&key).await;
    let (id, request, asked) = (bot_id.clone(), request_id.clone(), question.clone());
    let reservation = ctx
        .core
        .db
        .call(move |db| db.project_bots.reserve_consult(&id, &request, &asked))
        .await?;
    let chat_id = match reservation {
        ConsultReservation::Conflict => {
            return Err(ApiError::Conflict(
                "This requestId was already used for a different question".into(),
            ));
        }
        ConsultReservation::Closed => {
            return Err(ApiError::Conflict("This consult's chat was closed".into()));
        }
        ConsultReservation::Reserved { chat_id: Some(id) } => id,
        ConsultReservation::Reserved { chat_id: None } => {
            let provider = provider(&ctx, &bot, None, None).await?;
            let title = format!("{} consult", bot.name);
            let chat_id = create_chat(&ctx, &project_id, provider, &title).await?.id;
            let (id, request, chat) = (bot_id, request_id.clone(), chat_id.clone());
            ctx.core
                .db
                .call(move |db| db.project_bots.bind_consult(&id, &request, &chat))
                .await?;
            chat_id
        }
    };
    ask_once(&ctx, &chat_id, &request_id, question).await?;
    Ok(ok(json!({ "chatId": chat_id })))
}

/// Sends the question as the chat's keyed message unless it already went.
async fn ask_once(
    ctx: &AppCtx,
    chat_id: &str,
    request_id: &str,
    question: String,
) -> Result<(), ApiError> {
    let manager = &ctx.chat.chat_manager;
    let message_id = crate::acp_ws::keyed_message_id(chat_id, &format!("bot-consult:{request_id}"));
    let unavailable = |error: &dyn std::fmt::Display| {
        ApiError::new(StatusCode::SERVICE_UNAVAILABLE, error.to_string())
    };
    let sent = manager.prompt_status(chat_id, &message_id).await;
    if sent.map_err(|e| unavailable(&e))?.is_some() {
        return Ok(());
    }
    let submission = PromptSubmission {
        content: vec![LeafContent::Text {
            text: question.clone(),
            parent_tool_use_id: None,
        }],
        text: question,
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Hold,
        message_id: Some(message_id),
    };
    manager
        .submit_prompt(chat_id, submission)
        .await
        .map_err(|e| unavailable(&e))?;
    Ok(())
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
        .route(
            "/api/projects/{project_id}/bots/{bot_id}/consult",
            post(consult),
        )
}
