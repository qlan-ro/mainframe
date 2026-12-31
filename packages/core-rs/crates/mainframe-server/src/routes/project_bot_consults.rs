use crate::middleware::private;
use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::middleware::from_fn;
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_db::{ConsultQuestion, ConsultReservation};
use mainframe_types::chat::NewChat;
use mainframe_types::file_reference::FileReference;
use mainframe_types::project_bots::ProjectBot;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::turn_context::TurnContext;
use serde::Deserialize;
use serde_json::json;

use super::{create_chat, current, new_chat, provider, works_in_own_folder};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::attachments::{UploadAttachmentItem, check_files, save_files};
use crate::routes::body::RequestJson;
use crate::routes::project_bots::require_askable;

const MAX_REQUEST_ID: usize = 200;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Home {
    home_chat_id: String,
}

#[path = "project_consult_drafts.rs"]
mod context;
use context::{DraftRef, drafts, prompt};
#[path = "project_consult_checks.rs"]
mod checks;
#[path = "project_bot_handoffs.rs"]
mod handoffs;
#[path = "project_bot_questions.rs"]
mod questions;
use checks::{check_consult, check_message_id, check_project};
use questions::{ask_with_files, was_asked};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ConsultBody {
    request_id: String,
    question: String,
    home_chat_id: String,
    message_id: Option<String>,
    draft: Option<DraftRef>,
    file_reference: Option<FileReference>,
    /// Files and pictures the question brings along.
    attachments: Option<Vec<UploadAttachmentItem>>,
    project_instructions: Option<String>,
    project_knowledge: Option<Vec<String>>,
}

impl ConsultBody {
    fn turn_context(&self) -> TurnContext {
        TurnContext {
            file_reference: self.file_reference.clone(),
            project_instructions: self.project_instructions.clone(),
            project_knowledge: self.project_knowledge.clone(),
            ..TurnContext::default()
        }
    }
}

fn wrong_home() -> ApiError {
    ApiError::Conflict("This isn’t available from this chat. Reopen the project’s Home.".into())
}

fn cannot_ask() -> ApiError {
    ApiError::Conflict(
        "An archived, temporary or moved session can’t ask a bot. Ask from another session in this project."
            .into(),
    )
}

/// Refuses `chat` unless the user can ask a bot of `project` from it.
async fn require_origin(ctx: &AppCtx, project: &str, chat: &str) -> Result<(), ApiError> {
    let (project, chat) = (project.to_owned(), chat.to_owned());
    let can_ask = ctx
        .core
        .db
        .call(move |db| db.project_bots.can_ask(&project, &chat))
        .await?;
    can_ask.then_some(()).ok_or_else(cannot_ask)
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

/// A chat that works where `asker` works, or in the folder of a bot without a
/// project, and asks before it changes anything there.
fn beside(
    ctx: &AppCtx,
    bot: &ProjectBot,
    provider: (String, Option<String>),
    asker: &str,
) -> Result<NewChat, ApiError> {
    let chat = NewChat {
        permission_mode: Some(ExecutionMode::Default.as_str().into()),
        ..new_chat(ctx, bot, provider)
    };
    if works_in_own_folder(bot) {
        return Ok(chat);
    }
    let asker = current(ctx, asker)?;
    if asker.missing_directory_path.is_some() {
        return Err(ApiError::Conflict(
            "This session’s folder is gone, so a bot can’t work in it.".into(),
        ));
    }
    Ok(NewChat {
        bound_project_path: asker.bound_project_path,
        input_folders: asker.input_folders.unwrap_or_default(),
        worktree_path: asker.worktree_path,
        branch_name: asker.branch_name,
        ..chat
    })
}

/// Lists the consult in `chat` under the chat that asked, then tells every device.
async fn accept(ctx: &AppCtx, chat: &str) -> Result<(), ApiError> {
    let id = chat.to_owned();
    ctx.core
        .db
        .call(move |db| db.project_bots.accept_consult(&id))
        .await?;
    ctx.chat.chat_manager.emit_chat_updated(chat);
    Ok(())
}

/// Makes the consult's own chat and binds it to the request.
async fn open_chat(ctx: &AppCtx, bot: ProjectBot, body: &ConsultBody) -> Result<String, ApiError> {
    let provider = provider(ctx, &bot, None, None).await?;
    let title = format!("{} consult", bot.name);
    let place = beside(ctx, &bot, provider, &body.home_chat_id)?;
    let chat_id = create_chat(ctx, place, &title).await?.id;
    let (bot, request, chat) = (bot.id, body.request_id.clone(), chat_id.clone());
    ctx.core
        .db
        .call(move |db| db.project_bots.bind_consult(&bot, &request, &chat))
        .await?;
    for id in [&chat_id, &body.home_chat_id] {
        ctx.chat.chat_manager.refresh_agent_lineage(id);
    }
    Ok(chat_id)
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
    let bot = require_askable(ctx, project, bot_id).await?;
    check_consult(body, &bot)?;
    let files = check_files(body.attachments.clone().unwrap_or_default())?;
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
            open_chat(ctx, bot, body).await?
        }
    };
    require_origin(ctx, project, &body.home_chat_id).await?;
    let key = format!("bot-consult:{}", body.request_id);
    if !was_asked(ctx, &chat_id, &key).await? {
        let text = draft_once(&mut text, ctx, project, body).await?;
        let files = save_files(ctx, &chat_id, files).await?;
        let context = body.turn_context();
        ask_with_files(ctx, &chat_id, &key, text, context, files).await?;
    }
    accept(ctx, &chat_id).await?;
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
