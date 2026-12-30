//! The personal assistant hands one explicit text to a project's coordinator.
//! Each handoff runs in its own project chat; nothing from the assistant's
//! conversation travels with it.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::middleware::from_fn;
use axum::response::Response;
use axum::routing::get;
use mainframe_db::{ConsultReservation, HandoffMode};
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::ProjectBot;
use mainframe_types::turn_context::TurnContext;
use serde::Deserialize;
use serde_json::json;

use super::consults::{ask_once, check_project};
use super::{create_chat, in_project, provider};
use crate::ctx::AppCtx;
use crate::middleware::private;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;
use crate::routes::project_bots::check_text;

const MAX_REQUEST_ID: usize = 200;
const MAX_TITLE: usize = 60;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Home {
    home_chat_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct HandoffBody {
    request_id: String,
    home_chat_id: String,
    project_id: String,
    mode: HandoffMode,
    text: String,
    /// What the turn reads of that project when it is shared.
    project_instructions: Option<String>,
    project_knowledge: Option<Vec<String>>,
}

impl HandoffBody {
    fn turn_context(&self) -> TurnContext {
        TurnContext {
            project_instructions: self.project_instructions.clone(),
            project_knowledge: self.project_knowledge.clone(),
            ..TurnContext::default()
        }
    }
}

async fn require_assistant(ctx: &AppCtx, home: &str) -> Result<(), ApiError> {
    let home = home.to_owned();
    let current = ctx
        .core
        .db
        .call(move |db| db.project_bots.current_home(NO_PROJECT_ID, &home))
        .await?;
    if !current {
        return Err(ApiError::Conflict(
            "Reopen the current chat with your personal assistant.".into(),
        ));
    }
    Ok(())
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Query(home): Query<Home>,
) -> Result<Response, ApiError> {
    require_assistant(&ctx, &home.home_chat_id).await?;
    let rows = ctx
        .core
        .db
        .call(move |db| db.project_bots.assistant_handoffs(&home.home_chat_id))
        .await?;
    Ok(ok(rows))
}

fn check(body: &HandoffBody) -> Result<(), ApiError> {
    let bad = |message: &str| ApiError::new(StatusCode::BAD_REQUEST, message);
    let id = body.request_id.as_str();
    if id.trim().is_empty() || id.len() > MAX_REQUEST_ID {
        return Err(bad("A handoff needs a requestId of 1 to 200 characters"));
    }
    if body.text.trim().is_empty() {
        return Err(bad("Add the text to hand off"));
    }
    check_project(&body.turn_context())?;
    check_text(&body.text, "text")
}

async fn coordinator(ctx: &AppCtx, project: &str) -> Result<ProjectBot, ApiError> {
    let id = ctx.require_project(project).await?.id;
    ctx.core
        .db
        .call(move |db| db.project_bots.directory(&id))
        .await?
        .bots
        .into_iter()
        .find(|bot| bot.coordinator && !bot.shared)
        .ok_or_else(|| ApiError::NotFound("Coordinator not found".into()))
}

fn title(text: &str) -> String {
    let line = text.trim().lines().next().unwrap_or_default();
    line.chars().take(MAX_TITLE).collect()
}

async fn reserve(ctx: &AppCtx, body: &HandoffBody) -> Result<ConsultReservation, ApiError> {
    let (request, home, project, mode, text) = (
        body.request_id.clone(),
        body.home_chat_id.clone(),
        body.project_id.clone(),
        body.mode,
        body.text.clone(),
    );
    Ok(ctx
        .core
        .db
        .call(move |db| {
            db.project_bots
                .reserve_handoff(&request, &home, &project, mode, &text)
        })
        .await?)
}

async fn chat_for(ctx: &AppCtx, body: &HandoffBody, bot: &ProjectBot) -> Result<String, ApiError> {
    let chat_id = match reserve(ctx, body).await? {
        ConsultReservation::Conflict => {
            return Err(ApiError::Conflict(
                "This requestId was already used for a different handoff".into(),
            ));
        }
        ConsultReservation::Closed => {
            return Err(ApiError::Conflict("This handoff's chat was closed".into()));
        }
        ConsultReservation::Accepted { chat_id }
        | ConsultReservation::Reserved {
            chat_id: Some(chat_id),
        } => chat_id,
        ConsultReservation::Reserved { chat_id: None } => {
            let provider = provider(ctx, bot, None, None).await?;
            let chat_id = create_chat(
                ctx,
                in_project(&body.project_id, provider),
                &title(&body.text),
            )
            .await?
            .id;
            let (request, chat, name) =
                (body.request_id.clone(), chat_id.clone(), bot.name.clone());
            ctx.core
                .db
                .call(move |db| db.project_bots.bind_handoff(&request, &chat, &name))
                .await?;
            chat_id
        }
    };
    Ok(chat_id)
}

async fn hand_off(
    State(ctx): State<Arc<AppCtx>>,
    body: RequestJson<HandoffBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    check(&body)?;
    let _handing_off = ctx
        .chat
        .bot_locks
        .acquire(&format!("handoff:{}", body.request_id))
        .await;
    let bot = coordinator(&ctx, &body.project_id).await?;
    require_assistant(&ctx, &body.home_chat_id).await?;
    let chat_id = chat_for(&ctx, &body, &bot).await?;
    require_assistant(&ctx, &body.home_chat_id).await?;
    let key = format!("assistant-handoff:{}", body.request_id);
    ask_once(&ctx, &chat_id, &key, body.text.clone(), body.turn_context()).await?;
    let request = body.request_id.clone();
    ctx.core
        .db
        .call(move |db| db.project_bots.accept_handoff(&request))
        .await?;
    Ok(ok(json!({ "chatId": chat_id })))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/my-work/handoffs", get(list).post(hand_off))
        .layer(from_fn(private))
}
