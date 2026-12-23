use crate::middleware::private;
use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::middleware::from_fn;
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_db::{ConsultQuestion, ConsultReservation};
use mainframe_types::file_reference::FileReference;
use mainframe_types::project_bots::ProjectBot;
use mainframe_types::turn_context::{ProjectRules, TurnContext};
use serde::Deserialize;
use serde_json::json;

use super::{create_chat, provider, require_bot};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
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
#[path = "project_bot_questions.rs"]
mod questions;
use questions::was_asked;
pub(super) use questions::{ask_once, check_rules};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ConsultBody {
    request_id: String,
    question: String,
    home_chat_id: String,
    message_id: Option<String>,
    draft: Option<DraftRef>,
    file_reference: Option<FileReference>,
    project_rules: Option<ProjectRules>,
}

impl ConsultBody {
    /// What the bot reads with the question besides its own instructions.
    fn turn_context(&self) -> Option<TurnContext> {
        let context = TurnContext {
            file_reference: self.file_reference.clone(),
            ..self.project_rules.clone().unwrap_or_default().into()
        };
        (!context.is_empty()).then_some(context)
    }
}

/// Clients match this text, so every chat a bot can't be asked from gets it.
fn wrong_home() -> ApiError {
    ApiError::Conflict("Reopen the current project Home.".into())
}

/// Refuses `chat` unless the user can ask a bot of `project` from it.
async fn require_origin(ctx: &AppCtx, project: &str, chat: &str) -> Result<(), ApiError> {
    let (project, chat) = (project.to_owned(), chat.to_owned());
    let can_ask = ctx
        .core
        .db
        .call(move |db| db.project_bots.can_ask(&project, &chat))
        .await?;
    can_ask.then_some(()).ok_or_else(wrong_home)
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    Query(home): Query<Home>,
) -> Result<Response, ApiError> {
    let rows = ctx
        .core
        .db
        .call(move |db| {
            let (bots, home) = (&db.project_bots, home.home_chat_id);
            if !bots.keeps_consults(&project, &home)? {
                return Ok(None);
            }
            bots.consults(&project, &home).map(Some)
        })
        .await?;
    rows.map(ok).ok_or_else(wrong_home)
}

fn check_message_id(id: Option<&str>) -> Result<(), ApiError> {
    if id.is_some_and(|id| id.is_empty() || id.len() > MAX_REQUEST_ID) {
        return Err(ApiError::BadRequest(
            "A messageId needs 1 to 200 characters".into(),
        ));
    }
    Ok(())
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
    check_message_id(body.message_id.as_deref())?;
    if body.question.trim().is_empty() {
        return Err(bad("A consult needs a question"));
    }
    if let Some(problem) = body
        .file_reference
        .as_ref()
        .and_then(FileReference::problem)
    {
        return Err(bad(problem));
    }
    check_rules(body.project_rules.as_ref())?;
    check_text(&body.question, "question")
}

async fn reserve(
    ctx: &AppCtx,
    bot: &ProjectBot,
    body: &ConsultBody,
) -> Result<ConsultReservation, ApiError> {
    let (bot, request, home, message, question, draft) = (
        bot.id.clone(),
        body.request_id.clone(),
        body.home_chat_id.clone(),
        body.message_id.clone(),
        body.question.clone(),
        body.draft.clone(),
    );
    Ok(ctx
        .core
        .db
        .call(move |db| {
            let reference = draft.map(|d| serde_json::to_string(&d)).transpose()?;
            let asked = ConsultQuestion {
                home: &home,
                message_id: message.as_deref(),
                question: &question,
                draft: reference.as_deref(),
            };
            db.project_bots.reserve_consult(&bot, &request, &asked)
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

async fn was_reserved(
    ctx: &AppCtx,
    bot: &ProjectBot,
    body: &ConsultBody,
) -> Result<bool, ApiError> {
    let (bot, request) = (bot.id.clone(), body.request_id.clone());
    Ok(ctx
        .core
        .db
        .call(move |db| db.project_bots.consult_reserved(&bot, &request))
        .await?)
}

/// The prompt, built at most once. A retry of a consult that already went out
/// never builds it, so a draft edited since cannot refuse it.
async fn draft_once(
    text: &mut Option<String>,
    ctx: &AppCtx,
    project: &str,
    body: &ConsultBody,
) -> Result<String, ApiError> {
    if text.is_none() {
        *text = Some(prompt(ctx, project, body).await?);
    }
    Ok(text.clone().unwrap_or_default())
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
    require_origin(ctx, project, &body.home_chat_id).await?;
    let mut text = None;
    if !was_reserved(ctx, &bot, body).await? {
        draft_once(&mut text, ctx, project, body).await?;
    }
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
            draft_once(&mut text, ctx, project, body).await?;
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
    require_origin(ctx, project, &body.home_chat_id).await?;
    let key = format!("bot-consult:{}", body.request_id);
    if !was_asked(ctx, &chat_id, &key).await? {
        let text = draft_once(&mut text, ctx, project, body).await?;
        ask_once(ctx, &chat_id, &key, text, body.turn_context()).await?;
    }
    let accepted = chat_id.clone();
    ctx.core
        .db
        .call(move |db| db.project_bots.accept_consult(&accepted))
        .await?;
    Ok(chat_id)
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
