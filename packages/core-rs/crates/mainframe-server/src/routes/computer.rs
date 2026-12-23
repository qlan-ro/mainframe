//! Computer Use of one chat, for the interface.
//!
//! - `GET /api/chats/{id}/computer` tells where it stands.
//! - `POST /api/chats/{id}/computer/stop` ends the running action, the open
//!   question and the approval.
//!
//! There is no route that asks for an app or approves one, and there must not
//! be: an agent with a shell can call every route here. Asking takes a chat's
//! own MCP credential, and only the person's answer in the helper grants.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{get, post};

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok, ok_empty};

async fn state(
    State(ctx): State<Arc<AppCtx>>,
    Path(chat_id): Path<String>,
) -> Result<Response, ApiError> {
    ctx.require_chat(&chat_id).await?;
    let state = ctx.chat.orchestration.computer_state(&chat_id).await;
    state
        .map(ok)
        .map_err(|error| ApiError::internal("read computer state", error))
}

async fn stop(
    State(ctx): State<Arc<AppCtx>>,
    Path(chat_id): Path<String>,
) -> Result<Response, ApiError> {
    ctx.require_chat(&chat_id).await?;
    if let Some(computer) = ctx.chat.orchestration.computer() {
        computer.stop(&chat_id);
    }
    Ok(ok_empty())
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/computer", get(state))
        .route("/api/chats/{id}/computer/stop", post(stop))
}

#[cfg(test)]
#[path = "computer_tests.rs"]
pub(in crate::routes) mod tests;

#[cfg(test)]
#[path = "computer_lifecycle_tests.rs"]
mod lifecycle_tests;

#[cfg(test)]
#[path = "computer_privacy_tests.rs"]
mod privacy_tests;
