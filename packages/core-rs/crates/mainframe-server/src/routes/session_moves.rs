use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
};
use axum::Router;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_git::ContinuationError;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

mod destination;
pub(crate) mod eligible;
mod requests;
mod source;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Receipt {
    move_id: String,
    fingerprint: String,
}

impl Receipt {
    fn check(&self) -> Result<(), ApiError> {
        check_move_id(&self.move_id)?;
        if self.fingerprint.len() != 64 || !self.fingerprint.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(invalid("Invalid move reference."));
        }
        Ok(())
    }
}

fn check_move_id(id: &str) -> Result<(), ApiError> {
    let safe = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-');
    if (21..=64).contains(&id.len()) && id.bytes().all(safe) {
        return Ok(());
    }
    Err(invalid("Invalid move reference."))
}

fn invalid(text: &str) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, text)
}

fn conflict(text: &str) -> ApiError {
    ApiError::Conflict(text.into())
}

fn git_error(error: ContinuationError) -> ApiError {
    match error {
        ContinuationError::Git(_) | ContinuationError::Io(_) => {
            conflict("Couldn’t prepare this checkout. Check its files and Git status.")
        }
        other => conflict(&other.to_string()),
    }
}

/// A stable, nonsecret id for this worker's database, so a move link names its
/// destination the same way on every desktop and across re-pairing.
async fn worker_id(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let id = ctx
        .core
        .db
        .call(|db| db.project_bots.consult_origin())
        .await?;
    Ok(ok(serde_json::json!({ "id": id })))
}

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/continuation-worker-id", get(worker_id))
        .route("/api/chats/{chat}/move", get(source::status))
        .route("/api/chats/{chat}/move/review", post(source::review))
        .route("/api/chats/{chat}/move/export", post(source::export))
        .route("/api/chats/{chat}/move/commit", post(source::commit))
        .route("/api/chats/{chat}/move/resolve", post(source::resolve))
        .route("/api/chats/{chat}/move/requests", get(requests::list))
        .route(
            "/api/chats/{chat}/move/requests/{request}/decline",
            post(requests::decline),
        )
        .route(
            "/api/chats/{chat}/move/requests/{request}/accept",
            post(requests::accept),
        )
        .route(
            "/api/projects/{project}/continuations/review",
            post(destination::review),
        )
        .route(
            "/api/projects/{project}/continuations",
            get(destination::advertise),
        )
        .route(
            "/api/projects/{project}/continuations/stage",
            post(destination::stage).layer(DefaultBodyLimit::max(26 * 1024 * 1024)),
        )
        .route(
            "/api/projects/{project}/continuations/activate",
            post(destination::activate),
        )
        .route(
            "/api/projects/{project}/continuations/discard",
            post(destination::discard),
        )
        .layer(axum::middleware::from_fn(crate::middleware::private))
}

#[cfg(test)]
mod requests_tests;
#[cfg(test)]
mod tests;
