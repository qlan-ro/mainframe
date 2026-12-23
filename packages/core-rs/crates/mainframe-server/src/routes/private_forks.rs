//! A viewer's private continuation of a shared conversation: a project chat
//! on this worker whose history is a text snapshot of completed turns.
//! Creating it calls no provider; the first send hands the snapshot to the
//! viewer's own provider as quoted history, like a provider switch.

use std::sync::Arc;

use axum::Router;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;

use mainframe_types::chat::NewChat;
use mainframe_types::private_fork::{
    MAX_FORK_BODY_BYTES, MAX_FORK_ROWS, NewPrivateFork, PrivateForkRequest, completed_turns,
};

use super::project_bots::require_adapter;
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const FALLBACK_ADAPTER: &str = "claude";
const MAX_REQUEST_ID: usize = 128;
const MAX_TITLE: usize = 200;

fn invalid(message: &str) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, message)
}

/// The fork's request id, title and completed turns, or why it is refused.
fn validated(body: &PrivateForkRequest) -> Result<NewPrivateFork, ApiError> {
    let request_id = body.request_id.trim();
    if request_id.starts_with("move:") {
        return Err(invalid("Reserved request ID."));
    }
    if request_id.is_empty() || request_id.len() > MAX_REQUEST_ID {
        return Err(invalid("requestId must be 1 to 128 characters"));
    }
    let title = body.title.trim();
    if title.is_empty() || title.chars().count() > MAX_TITLE {
        return Err(invalid("title must be 1 to 200 characters"));
    }
    if body.rows.len() > MAX_FORK_ROWS {
        return Err(invalid("A fork can copy at most 5000 rows"));
    }
    let rows = completed_turns(&body.rows);
    if rows.is_empty() {
        return Err(invalid("The conversation has no completed turn to fork"));
    }
    Ok(NewPrivateFork {
        continuation: None,
        request_id: request_id.to_owned(),
        title: title.to_owned(),
        rows,
    })
}

async fn provider(ctx: &AppCtx, requested: Option<String>) -> Result<String, ApiError> {
    let adapter_id = match requested.filter(|id| !id.is_empty()) {
        Some(id) => id,
        None => ctx
            .core
            .db
            .call(|db| db.settings.get("general", "defaultAdapterId"))
            .await?
            .unwrap_or_else(|| FALLBACK_ADAPTER.to_owned()),
    };
    require_adapter(ctx, &adapter_id)?;
    Ok(adapter_id)
}

async fn fork(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    body: RequestJson<PrivateForkRequest>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    ctx.require_project(&project_id).await?;
    let fork = validated(&body)?;
    let new_chat = NewChat {
        project_id,
        adapter_id: provider(&ctx, body.adapter_id).await?,
        ..NewChat::default()
    };
    let manager = &ctx.chat.chat_manager;
    let outcome = manager
        .create_private_fork(new_chat, &fork)
        .await
        .map_err(|error| ApiError::from_domain(&error))?;
    let chat = manager
        .get_chat(&outcome.chat.id)
        .ok_or_else(ApiError::chat_not_found)?;
    Ok(ok(chat))
}

/// For a person who lost access to the shared project behind this local one. The project's own
/// sessions stay where they are.
async fn release(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
) -> Result<Response, ApiError> {
    if !ctx.core.personal_worker {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "Forks move to “No project” only on a personal worker.",
        ));
    }
    let project = ctx.require_project(&project_id).await?;
    let released = ctx.chat.chat_manager.release_private_forks(&project.id);
    let released = released
        .await
        .map_err(|error| ApiError::internal("release private forks", error))?;
    Ok(ok(serde_json::json!({ "releasedChatIds": released })))
}

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{project_id}/private-forks",
            post(fork).layer(DefaultBodyLimit::max(MAX_FORK_BODY_BYTES)),
        )
        .route(
            "/api/projects/{project_id}/private-forks/release",
            post(release),
        )
}

#[cfg(test)]
#[path = "private_forks_tests.rs"]
mod tests;
