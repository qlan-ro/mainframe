use std::{net::SocketAddr, sync::Arc};

use axum::Router;
use axum::extract::{ConnectInfo, Path, Query, Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::{Next, from_fn};
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_db::ConsultReservation;
use mainframe_runtime::auth::TokenPayload;
use mainframe_types::content::LeafContent;
use mainframe_types::project_bots::ProjectBot;
use serde::Deserialize;
use serde_json::json;

use super::{create_chat, provider, require_bot};
use crate::ctx::AppCtx;
use crate::net::is_loopback_request;
use crate::respond::{ApiError, fail, ok};
use crate::routes::body::RequestJson;
use crate::routes::project_bots::check_text;

const MAX_REQUEST_ID: usize = 200;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Home {
    home_chat_id: String,
}

#[path = "project_consult_drafts.rs"]
mod context;
use context::{DraftRef, drafts, prompt};
#[path = "project_bot_handoffs.rs"]
mod handoffs;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ConsultBody {
    request_id: String,
    question: String,
    home_chat_id: String,
    draft: Option<DraftRef>,
}

async fn require_home(ctx: &AppCtx, project: &str, home: &str) -> Result<(), ApiError> {
    let (project, home) = (project.to_owned(), home.to_owned());
    if !ctx
        .core
        .db
        .call(move |db| db.project_bots.current_home(&project, &home))
        .await?
    {
        return Err(ApiError::Conflict(
            "Reopen the current project Home.".into(),
        ));
    }
    Ok(())
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    Query(home): Query<Home>,
) -> Result<Response, ApiError> {
    require_home(&ctx, &project, &home.home_chat_id).await?;
    let rows = ctx
        .core
        .db
        .call(move |db| db.project_bots.consults(&project, &home.home_chat_id))
        .await?;
    Ok(ok(rows))
}

fn check_consult(body: &ConsultBody, bot: &ProjectBot) -> Result<(), ApiError> {
    let bad = |message: &str| ApiError::new(StatusCode::BAD_REQUEST, message);
    if bot.coordinator {
        return Err(bad("Only a specialist can be consulted"));
    }
    if bot.shared {
        return Err(bad("Choose a private bot for a consult."));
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

/// Sends `prompt` as the chat's message keyed by `key` unless it already went.
pub(super) async fn ask_once(
    ctx: &AppCtx,
    chat_id: &str,
    key: &str,
    prompt: String,
) -> Result<(), ApiError> {
    let manager = &ctx.chat.chat_manager;
    let message_id = crate::acp_ws::keyed_message_id(chat_id, key);
    let unavailable = |error: &dyn std::fmt::Display| {
        ApiError::new(StatusCode::SERVICE_UNAVAILABLE, error.to_string())
    };
    let sent = manager.prompt_status(chat_id, &message_id).await;
    if sent.map_err(|e| unavailable(&e))?.is_some() {
        return Ok(());
    }
    let submission = PromptSubmission {
        content: vec![LeafContent::Text {
            text: prompt.clone(),
            parent_tool_use_id: None,
        }],
        text: prompt,
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Hold,
        message_id: Some(message_id),
        turn_context: None,
    };
    manager
        .submit_prompt(chat_id, submission)
        .await
        .map_err(|e| unavailable(&e))?;
    Ok(())
}

async fn reserve(
    ctx: &AppCtx,
    bot: &ProjectBot,
    body: &ConsultBody,
) -> Result<ConsultReservation, ApiError> {
    let (bot, request, home, question, draft) = (
        bot.id.clone(),
        body.request_id.clone(),
        body.home_chat_id.clone(),
        body.question.clone(),
        body.draft.clone(),
    );
    Ok(ctx
        .core
        .db
        .call(move |db| {
            let reference = draft.map(|d| serde_json::to_string(&d)).transpose()?;
            db.project_bots
                .reserve_consult(&bot, &request, &home, &question, reference.as_deref())
        })
        .await?)
}

async fn consult(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, bot_id)): Path<(String, String)>,
    body: RequestJson<ConsultBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    let chat_id = start_consult(&ctx, &project, &bot_id, &body).await?;
    Ok(ok(json!({ "chatId": chat_id })))
}

/// Starts `body`'s consult once, in its own chat, and returns that chat.
/// A repeated request id returns the same chat without asking again.
async fn start_consult(
    ctx: &AppCtx,
    project: &str,
    bot_id: &str,
    body: &ConsultBody,
) -> Result<String, ApiError> {
    let key = format!("consult:{bot_id}:{}", body.request_id);
    let _consulting = ctx.chat.bot_locks.acquire(&key).await;
    let bot = require_bot(ctx, project, bot_id).await?;
    check_consult(body, &bot)?;
    require_home(ctx, project, &body.home_chat_id).await?;
    let text = prompt(ctx, project, body).await?;
    let chat_id = match reserve(ctx, &bot, body).await? {
        ConsultReservation::Conflict => {
            return Err(ApiError::Conflict(
                "This requestId was already used for a different consult".into(),
            ));
        }
        ConsultReservation::Closed => {
            return Err(ApiError::Conflict("This consult's chat was closed".into()));
        }
        ConsultReservation::Accepted { chat_id } => return Ok(chat_id),
        ConsultReservation::Reserved { chat_id: Some(id) } => id,
        ConsultReservation::Reserved { chat_id: None } => {
            let provider = provider(ctx, &bot, None, None).await?;
            let title = format!("{} consult", bot.name);
            let chat_id = create_chat(ctx, project, provider, &title).await?.id;
            let (bot, request, chat) = (bot.id, body.request_id.clone(), chat_id.clone());
            ctx.core
                .db
                .call(move |db| db.project_bots.bind_consult(&bot, &request, &chat))
                .await?;
            chat_id
        }
    };
    require_home(ctx, project, &body.home_chat_id).await?;
    let key = format!("bot-consult:{}", body.request_id);
    ask_once(ctx, &chat_id, &key, text).await?;
    let accepted = chat_id.clone();
    ctx.core
        .db
        .call(move |db| db.project_bots.accept_consult(&accepted))
        .await?;
    Ok(chat_id)
}

pub(super) async fn private(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if !is_loopback_request(peer, request.headers())
        && request.extensions().get::<TokenPayload>().is_none()
    {
        return fail(StatusCode::UNAUTHORIZED, "Unauthorized");
    }
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/{project_id}/bots/consults", get(list))
        .route(
            "/api/projects/{project_id}/bots/consult-drafts",
            get(drafts),
        )
        .route(
            "/api/projects/{project_id}/bots/{bot_id}/consult",
            post(consult),
        )
        .merge(handoffs::router())
        .layer(from_fn(private))
}
