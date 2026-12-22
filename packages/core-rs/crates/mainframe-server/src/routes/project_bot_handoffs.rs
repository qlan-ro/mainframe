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
use serde::Deserialize;

use super::{ConsultBody, Home, require_bot, require_home, start_consult};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Decision {
    home_chat_id: String,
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

async fn approve(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: RequestJson<Decision>,
) -> Result<Response, ApiError> {
    let home = body.0?.home_chat_id;
    let _deciding = ctx.chat.bot_locks.acquire(&format!("handoff:{id}")).await;
    let found = proposal(&ctx, &project, &id, &home).await?;
    if found.status == HandoffStatus::Declined {
        return Err(ApiError::Conflict("This handoff was declined.".into()));
    }
    let bot = require_bot(&ctx, &project, &found.bot_id).await?;
    if found.status == HandoffStatus::Pending && bot.delegation == BotDelegation::Manual {
        return Err(ApiError::Conflict(format!(
            "{0} is set to Manual, so it takes no proposals. Nothing was sent. Decline this \
             proposal or ask {0} directly.",
            bot.name
        )));
    }
    decide(&ctx, &id, HandoffStatus::Approved).await?;
    let consult = ConsultBody {
        request_id: handoff_request_id(&id),
        question: found.question,
        home_chat_id: home.clone(),
        message_id: None,
        draft: None,
        file_reference: None,
    };
    start_consult(&ctx, &project, &found.bot_id, &consult).await?;
    Ok(ok(proposal(&ctx, &project, &id, &home).await?))
}

async fn decline(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: RequestJson<Decision>,
) -> Result<Response, ApiError> {
    let home = body.0?.home_chat_id;
    let _deciding = ctx.chat.bot_locks.acquire(&format!("handoff:{id}")).await;
    let found = proposal(&ctx, &project, &id, &home).await?;
    if found.status == HandoffStatus::Approved {
        return Err(ApiError::Conflict(
            "This handoff was already approved.".into(),
        ));
    }
    decide(&ctx, &id, HandoffStatus::Declined).await?;
    Ok(ok(proposal(&ctx, &project, &id, &home).await?))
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
}
