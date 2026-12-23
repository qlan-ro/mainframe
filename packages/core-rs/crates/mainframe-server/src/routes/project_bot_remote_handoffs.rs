//! A handoff to a specialist on another of the person's workers. This worker
//! records the decision. The person's app asks the bot there, under
//! `handoff:{id}`, and reports the chat it runs in, so a repeated approval
//! finds the same run.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::post;
use mainframe_db::{HandoffElsewhere, HandoffProposal, HandoffStatus};
use serde::Deserialize;

use super::proposal;
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const MAX_ID: usize = 200;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Started {
    home_chat_id: String,
    /// The chat the bot answers in, on its own worker.
    chat_id: String,
}

fn check_id(id: &str, name: &str) -> Result<(), ApiError> {
    if id.trim().is_empty() || id.len() > MAX_ID {
        return Err(ApiError::BadRequest(format!(
            "{name} needs 1 to {MAX_ID} characters"
        )));
    }
    Ok(())
}

/// Records the approval of `found`; nothing runs on this worker.
pub(super) async fn approve(
    ctx: &AppCtx,
    found: &HandoffProposal,
    remote_home: Option<String>,
    message_id: Option<String>,
) -> Result<(), ApiError> {
    let Some(remote_home) = remote_home else {
        return Err(ApiError::BadRequest(format!(
            "{} is on another worker. Update Mainframe to approve this.",
            found.name
        )));
    };
    check_id(&remote_home, "remoteHomeChatId")?;
    let id = found.id.clone();
    ctx.core
        .db
        .call(move |db| {
            db.project_bots
                .approve_remote_handoff(&id, &remote_home, message_id.as_deref())
        })
        .await?;
    Ok(())
}

/// Declines `found`. Once approved it may be running there, so the app has to
/// look first and say it `never_started`.
pub(super) async fn decline(
    ctx: &AppCtx,
    found: &HandoffProposal,
    elsewhere: &HandoffElsewhere,
    never_started: bool,
) -> Result<(), ApiError> {
    if found.status == HandoffStatus::Approved && !never_started {
        return Err(ApiError::Conflict(format!(
            "{} on {} may already have this question.",
            found.name, elsewhere.worker_name
        )));
    }
    let id = found.id.clone();
    ctx.core
        .db
        .call(move |db| db.project_bots.decline_remote_handoff(&id))
        .await?;
    Ok(())
}

async fn started(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: RequestJson<Started>,
) -> Result<Response, ApiError> {
    let Started {
        home_chat_id: home,
        chat_id,
    } = body.0?;
    check_id(&chat_id, "chatId")?;
    let _deciding = ctx.chat.bot_locks.acquire(&format!("handoff:{id}")).await;
    let found = proposal(&ctx, &project, &id, &home).await?;
    let approved = found.elsewhere.is_some_and(|e| e.home_chat_id.is_some());
    if !approved {
        return Err(ApiError::Conflict("Approve this handoff first.".into()));
    }
    let handoff = id.clone();
    ctx.core
        .db
        .call(move |db| db.project_bots.start_remote_handoff(&handoff, &chat_id))
        .await?;
    Ok(ok(proposal(&ctx, &project, &id, &home).await?))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new().route(
        "/api/projects/{project_id}/bots/handoffs/{handoff_id}/started",
        post(started),
    )
}
