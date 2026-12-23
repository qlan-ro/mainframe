//! `POST /shared-bot/messages`: the only call that starts a turn. A direct
//! question joins the member's one direct thread; a consult opens its own.
//! Nothing waits in a queue: a queued question would still run after its
//! member lost access.

use std::sync::Arc;

use axum::Extension;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::Response;
use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission, SendError};
use mainframe_db::shared_bots::{
    self, SharedBotDefinition, SharedKind, SharedRequest, SharedReservation,
};
use mainframe_types::chat::NewChat;
use mainframe_types::content::LeafContent;
use mainframe_types::settings::ExecutionMode;
use serde::Deserialize;
use serde_json::json;

use super::access::{Access, Gate};
use super::sessions::is_running;
use super::{model, refuse};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const MAX_REQUEST_ID: usize = 200;
const MAX_QUESTION: usize = 20_000;
/// Each one is a provider process on the server the whole audience shares.
const MAX_RUNNING: usize = 8;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct MessageBody {
    kind: SharedKind,
    request_id: String,
    question: String,
    audience_revision: i64,
}

fn check(body: &MessageBody) -> Result<(), ApiError> {
    let id = body.request_id.as_str();
    if id.trim().is_empty() || id.len() > MAX_REQUEST_ID {
        return Err(ApiError::BadRequest(
            "requestId must be 1 to 200 characters".into(),
        ));
    }
    let question = body.question.trim();
    if question.is_empty() || question.chars().count() > MAX_QUESTION {
        return Err(ApiError::BadRequest(
            "question must be 1 to 20000 characters".into(),
        ));
    }
    Ok(())
}

fn unavailable(message: &str) -> ApiError {
    ApiError::Unavailable(message.into())
}

/// The bot's provider must be on this worker: no other account stands in.
fn require_provider(ctx: &AppCtx, access: &Access) -> Result<(), ApiError> {
    ctx.core
        .adapter_registry
        .get(&access.bot.adapter_id)
        .map(|_| ())
        .ok_or_else(|| unavailable("This bot's provider is not available on its worker."))
}

/// Refuses another conversation while the member's own already fill their part of the server.
async fn require_room(ctx: &AppCtx, access: &Access) -> Result<(), ApiError> {
    let bot = access.bot.id.clone();
    let list = ctx
        .core
        .db
        .call(move |db| shared_bots::sessions(db.connection(), &bot));
    let own = list.await?.into_iter().filter(|(session, chat)| {
        session.membership_id == access.membership_id && is_running(ctx, chat)
    });
    if own.count() < MAX_RUNNING {
        return Ok(());
    }
    Err(ApiError::Conflict(format!(
        "{} is still answering {MAX_RUNNING} of your questions. Wait for one or stop it, then send again.",
        access.bot.name
    )))
}

async fn create_chat(ctx: &AppCtx, access: &Access, kind: SharedKind) -> Result<String, ApiError> {
    let new_chat = NewChat {
        project_id: access.project_id.clone(),
        adapter_id: access.bot.adapter_id.clone(),
        model: access.bot.model.clone().filter(|m| !m.trim().is_empty()),
        permission_mode: Some(ExecutionMode::Default.as_str().to_owned()),
        ..NewChat::default()
    };
    let manager = &ctx.chat.chat_manager;
    let chat = manager
        .create_chat_with_defaults(new_chat, None, None)
        .await
        .map_err(|error| ApiError::from_domain(&error))?;
    let title = match kind {
        SharedKind::Direct => format!("{} conversation", access.bot.name),
        SharedKind::Consult => format!("{} consult", access.bot.name),
    };
    if let Err(error) = manager.rename_chat(&chat.id, &title) {
        tracing::warn!(chat_id = chat.id, %error, "naming a shared bot chat failed");
    }
    Ok(chat.id)
}

/// Sends the question as the chat's keyed message unless it already went.
async fn ask_once(ctx: &AppCtx, chat_id: &str, key: &str, question: &str) -> Result<(), ApiError> {
    let manager = &ctx.chat.chat_manager;
    let message_id = crate::acp_ws::keyed_message_id(chat_id, key);
    let failed = |error: &dyn std::fmt::Display| unavailable(&error.to_string());
    if manager
        .prompt_status(chat_id, &message_id)
        .await
        .map_err(|e| failed(&e))?
        .is_some()
    {
        return Ok(());
    }
    let submission = PromptSubmission {
        content: vec![LeafContent::Text {
            text: question.to_owned(),
            parent_tool_use_id: None,
        }],
        text: question.to_owned(),
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Now,
        message_id: Some(message_id),
        turn_context: None,
    };
    manager
        .submit_prompt(chat_id, submission)
        .await
        .map_err(|error| match error {
            SendError::NotIdle => ApiError::Conflict(error.to_string()),
            error => failed(&error),
        })?;
    Ok(())
}

fn definition(access: &Access) -> SharedBotDefinition {
    SharedBotDefinition {
        bot_id: access.bot.id.clone(),
        name: access.bot.name.clone(),
        instructions: access.bot.instructions.clone(),
        project_instructions: access.project_instructions.clone(),
        knowledge: access.knowledge.clone(),
        skills: access.bot.skills.clone(),
    }
}

/// The session the request runs in, and its chat when it still needs a send.
async fn reserve(
    ctx: &AppCtx,
    access: &Access,
    body: &MessageBody,
) -> Result<(String, Option<String>), ApiError> {
    let (bot, member) = (access.bot.id.clone(), access.membership_id.clone());
    let (request, kind, question) = (body.request_id.clone(), body.kind, body.question.clone());
    let reserved = ctx
        .core
        .db
        .call(move |db| {
            let request = SharedRequest {
                bot_id: &bot,
                membership_id: &member,
                request_id: &request,
                kind,
                question: &question,
            };
            shared_bots::reserve(db.connection(), &request, &nanoid::nanoid!())
        })
        .await?;
    match reserved {
        SharedReservation::Conflict => Err(ApiError::Conflict(
            "This requestId was already used for a different message".into(),
        )),
        SharedReservation::Closed => Err(ApiError::Conflict("This conversation was closed".into())),
        SharedReservation::Accepted { session_id } => Ok((session_id, None)),
        SharedReservation::Reserved {
            session_id,
            chat_id: Some(chat),
        } => Ok((session_id, Some(chat))),
        SharedReservation::Reserved {
            session_id,
            chat_id: None,
        } => {
            require_room(ctx, access).await?;
            let chat = create_chat(ctx, access, body.kind).await?;
            let (session, bound) = (session_id.clone(), chat.clone());
            ctx.core
                .db
                .call(move |db| shared_bots::bind_chat(db.connection(), &session, &bound))
                .await?;
            Ok((session_id, Some(chat)))
        }
    }
}

fn check_audience(body: &MessageBody, access: &Access) -> Result<(), ApiError> {
    if access.bot.removed {
        return Err(ApiError::Conflict(format!(
            "{} was removed. You can still read this conversation.",
            access.bot.name
        )));
    }
    if body.audience_revision != access.bot.audience_revision {
        return Err(ApiError::Conflict(
            "Worker access changed. Check who can read this message before sending again.".into(),
        ));
    }
    Ok(())
}

pub(super) async fn send(
    State(ctx): State<Arc<AppCtx>>,
    Extension(gate): Extension<Arc<Gate>>,
    Extension(access): Extension<Arc<Access>>,
    headers: HeaderMap,
    body: RequestJson<MessageBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    check(&body)?;
    let key = format!("shared-bot:{}:{}", access.bot.id, access.membership_id);
    let _sending = ctx.chat.bot_locks.acquire(&key).await;
    // The member's earlier messages can take a while, and their access may have ended since.
    let access = match gate.admit(&headers).await {
        Ok(access) => access,
        Err(denied) => return Ok(refuse(denied)),
    };
    check_audience(&body, &access)?;
    ctx.require_project(&access.project_id)
        .await
        .map_err(|_| unavailable("This bot's workspace is not available on its worker."))?;
    require_provider(&ctx, &access)?;
    let (session_id, chat) = reserve(&ctx, &access, &body).await?;
    if let Some(chat_id) = chat {
        let saved = definition(&access);
        ctx.core
            .db
            .call(move |db| shared_bots::save_definition(db.connection(), &saved))
            .await?;
        model::follow(&ctx, &access, &chat_id).await?;
        let message_key = format!("shared-bot:{}:{}", access.membership_id, body.request_id);
        ask_once(&ctx, &chat_id, &message_key, &body.question).await?;
        let (bot, member, request) = (
            access.bot.id.clone(),
            access.membership_id.clone(),
            body.request_id.clone(),
        );
        ctx.core
            .db
            .call(move |db| shared_bots::accept(db.connection(), &bot, &member, &request))
            .await?;
    }
    Ok(ok(json!({ "id": session_id })))
}
