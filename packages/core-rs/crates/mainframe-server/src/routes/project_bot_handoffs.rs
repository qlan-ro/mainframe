//! `/api/projects/{projectId}/bots/handoffs`: the handoffs a Home's
//! coordinator proposed, and the member's one decision on each. Approval
//! starts the proposed question as an ordinary consult of that Home.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_db::{HandoffProposal, HandoffStatus, handoff_request_id};
use mainframe_types::project_bots::BotDelegation;
use mainframe_types::turn_context::TurnContext;
use serde::Deserialize;

#[path = "project_bot_remote_handoffs.rs"]
mod remote;

use super::{
    ConsultBody, Home, check_message_id, check_project, require_bot, start_consult, wrong_home,
};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Decision {
    home_chat_id: String,
    /// The message the approved consult's answer belongs under.
    message_id: Option<String>,
    /// What the approved consult reads of a shared project.
    project_instructions: Option<String>,
    project_knowledge: Option<Vec<String>>,
    /// The Home on the bot's worker, for a bot on another one.
    remote_home_chat_id: Option<String>,
    /// The bot's worker has no trace of an approved handoff.
    #[serde(default)]
    never_started: bool,
}

/// Only the project's current coordinator conversation decides on handoffs.
async fn require_home(ctx: &AppCtx, project: &str, home: &str) -> Result<(), ApiError> {
    let (project, home) = (project.to_owned(), home.to_owned());
    if !ctx
        .core
        .db
        .call(move |db| db.project_bots.current_home(&project, &home))
        .await?
    {
        return Err(wrong_home());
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
        .call(move |db| db.project_bots.handoffs(&project, &home.home_chat_id))
        .await?;
    Ok(ok(rows))
}

/// The proposal `id` of this project's current Home `home`.
async fn proposal(
    ctx: &AppCtx,
    project: &str,
    id: &str,
    home: &str,
) -> Result<HandoffProposal, ApiError> {
    require_home(ctx, project, home).await?;
    let (project, id) = (project.to_owned(), id.to_owned());
    ctx.core
        .db
        .call(move |db| db.project_bots.handoff(&project, &id))
        .await?
        .filter(|p| p.home_chat_id == home)
        .ok_or_else(|| ApiError::NotFound("Handoff not found".into()))
}

async fn decide(ctx: &AppCtx, id: &str, status: HandoffStatus) -> Result<(), ApiError> {
    let id = id.to_owned();
    Ok(ctx
        .core
        .db
        .call(move |db| db.project_bots.decide_handoff(&id, status))
        .await?)
}

/// A proposal made before the project was set to Manual waits for nobody.
async fn refuse_manual(
    ctx: &AppCtx,
    project: &str,
    found: &HandoffProposal,
) -> Result<(), ApiError> {
    let project = project.to_owned();
    let delegation = ctx
        .core
        .db
        .call(move |db| db.project_bots.delegation(&project))
        .await?;
    if found.status == HandoffStatus::Pending && delegation == BotDelegation::Manual {
        return Err(ApiError::Conflict(format!(
            "Delegation is set to Manual in this project. Nothing was sent. Decline this \
             proposal or ask {} directly.",
            found.name
        )));
    }
    Ok(())
}

/// Answers with the decided proposal, once the chat list knows of it.
async fn settled(ctx: &AppCtx, project: &str, id: &str, home: &str) -> Result<Response, ApiError> {
    ctx.chat.chat_manager.emit_chat_updated(home);
    Ok(ok(proposal(ctx, project, id, home).await?))
}

/// The chat may have moved on since a first try that didn't start.
async fn first_message(
    ctx: &AppCtx,
    found: &HandoffProposal,
    asked: Option<String>,
) -> Result<Option<String>, ApiError> {
    let (bot, request) = (found.bot_id.clone(), handoff_request_id(&found.id));
    Ok(ctx
        .core
        .db
        .call(move |db| db.project_bots.consult_message(&bot, &request, asked))
        .await?)
}

async fn approve(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: RequestJson<Decision>,
) -> Result<Response, ApiError> {
    let Decision {
        home_chat_id: home,
        message_id,
        project_instructions,
        project_knowledge,
        remote_home_chat_id,
        ..
    } = body.0?;
    check_message_id(message_id.as_deref())?;
    let rules = TurnContext {
        project_instructions,
        project_knowledge,
        ..TurnContext::default()
    };
    check_project(&rules)?;
    let _deciding = ctx.chat.bot_locks.acquire(&format!("handoff:{id}")).await;
    let found = proposal(&ctx, &project, &id, &home).await?;
    if found.status == HandoffStatus::Declined {
        return Err(ApiError::Conflict("This handoff was declined.".into()));
    }
    if found.chat_id.is_some() {
        return Ok(ok(found));
    }
    if found.elsewhere.is_none() {
        require_bot(&ctx, &project, &found.bot_id).await?;
    }
    refuse_manual(&ctx, &project, &found).await?;
    if found.elsewhere.is_some() {
        remote::approve(&ctx, &found, remote_home_chat_id, message_id).await?;
        return settled(&ctx, &project, &id, &home).await;
    }
    decide(&ctx, &id, HandoffStatus::Approved).await?;
    let consult = ConsultBody {
        request_id: handoff_request_id(&id),
        message_id: first_message(&ctx, &found, message_id).await?,
        question: found.question,
        home_chat_id: home.clone(),
        draft: None,
        file_reference: None,
        attachments: None,
        project_instructions: rules.project_instructions,
        project_knowledge: rules.project_knowledge,
    };
    start_consult(&ctx, &project, &found.bot_id, &consult).await?;
    settled(&ctx, &project, &id, &home).await
}

async fn decline(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: RequestJson<Decision>,
) -> Result<Response, ApiError> {
    let Decision {
        home_chat_id: home,
        never_started,
        ..
    } = body.0?;
    let _deciding = ctx.chat.bot_locks.acquire(&format!("handoff:{id}")).await;
    let found = proposal(&ctx, &project, &id, &home).await?;
    if found.chat_id.is_some() {
        return Err(ApiError::Conflict(
            "This handoff has already started.".into(),
        ));
    }
    match &found.elsewhere {
        Some(elsewhere) => remote::decline(&ctx, &found, elsewhere, never_started).await?,
        None => decide(&ctx, &id, HandoffStatus::Declined).await?,
    }
    settled(&ctx, &project, &id, &home).await
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/{project_id}/bots/handoffs", get(list))
        .route(
            "/api/projects/{project_id}/bots/handoffs/{handoff_id}/approve",
            post(approve),
        )
        .route(
            "/api/projects/{project_id}/bots/handoffs/{handoff_id}/decline",
            post(decline),
        )
        .merge(remote::router())
}
