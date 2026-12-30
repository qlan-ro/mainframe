//! Computer Use for the interface: of this computer, of one chat, and the
//! always allowed apps.
//!
//! - `GET /api/computer` tells whether this computer can have it and where its
//!   helper stands.
//! - `GET /api/chats/{id}/computer` tells where it stands.
//! - `POST /api/chats/{id}/computer/stop` ends the running action, the open
//!   question and the approval.
//! - `GET /api/computer/always-allowed` lists the apps the person always allows.
//! - `DELETE /api/computer/always-allowed/{entryId}` takes one back.
//!
//! There is no route that asks for an app, approves one or adds one to the list,
//! and there must not be: an agent with a shell can call every route here. Asking takes a chat's
//! own MCP credential, and only the person's answer in the helper grants.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{delete, get, post};
use mainframe_computer::ComputerError;
use mainframe_types::computer::{AlwaysAllowedApp, ComputerHost, ComputerState};

use crate::ctx::AppCtx;
use crate::respond::{ApiError, fail, ok, ok_empty};

async fn host(State(ctx): State<Arc<AppCtx>>) -> Response {
    match ctx.chat.orchestration.computer() {
        Some(computer) => ok(computer.host().await),
        None => ok(ComputerHost {
            supported: false,
            state: ComputerState::Off,
        }),
    }
}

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

async fn always_allowed(State(ctx): State<Arc<AppCtx>>) -> Response {
    let Some(computer) = ctx.chat.orchestration.computer() else {
        return ok(Vec::<AlwaysAllowedApp>::new());
    };
    list(computer.always_allowed().await)
}

async fn revoke(State(ctx): State<Arc<AppCtx>>, Path(entry_id): Path<String>) -> Response {
    let Some(computer) = ctx.chat.orchestration.computer() else {
        return ok(Vec::<AlwaysAllowedApp>::new());
    };
    list(computer.revoke_always_allowed(&entry_id).await)
}

/// Only the helper has the list, so without it there is nothing to show.
fn list(apps: Result<Vec<AlwaysAllowedApp>, ComputerError>) -> Response {
    match apps {
        Ok(apps) => ok(apps),
        Err(error) => fail(StatusCode::SERVICE_UNAVAILABLE, error.to_string()),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/computer", get(host))
        .route("/api/chats/{id}/computer", get(state))
        .route("/api/chats/{id}/computer/stop", post(stop))
        .route("/api/computer/always-allowed", get(always_allowed))
        .route("/api/computer/always-allowed/{entry_id}", delete(revoke))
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

#[cfg(test)]
#[path = "computer_waiting_tests.rs"]
mod waiting_tests;
