use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
    routes::branch_sources::Cloud,
};
use axum::extract::{DefaultBodyLimit, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post, put};
use axum::{Extension, Router};
use mainframe_git::{ContinuationError, GitNetwork, UnsupportedKind};
use mainframe_types::session_move::MAX_MOVE_LEAVE_OUT;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

mod arrived;
mod attachments;
mod bot_exchanges;
mod clones;
mod conversation;
mod destination;
pub(crate) mod eligible;
mod handoffs;
mod next_step;
mod remotes;
mod requests;
mod scheduled;
mod source;
mod state;
mod transfer;
pub(crate) use handoffs::watch_kept;
pub(crate) use transfer::MOVE_CONTENT_TYPE;

pub(crate) const LEFT_ATTACHMENT: &str = "\n[Attachment left behind: ";

const MAX_PATH_BYTES: usize = 4096;

/// What the move routes reach outside this worker, and the clones in progress.
#[derive(Default)]
struct Services {
    cloud: Option<Cloud>,
    network: GitNetwork,
    clones: clones::Clones,
    arrivals: handoffs::Arrivals,
}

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
    if !(21..=64).contains(&id.len()) || !id.bytes().all(safe) {
        return Err(invalid("Invalid move reference."));
    }
    Ok(())
}

/// Paths by name only. The capture refuses one that isn't a new file.
fn check_left_out(paths: &[String]) -> Result<(), ApiError> {
    let whole = |path: &String| !path.is_empty() && path.len() <= MAX_PATH_BYTES;
    if paths.len() > MAX_MOVE_LEAVE_OUT || !paths.iter().all(whole) {
        return Err(invalid("Check the files to leave out."));
    }
    Ok(())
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
        other => match refusal_code(&other) {
            Some(code) => ApiError::Refused {
                code,
                message: other.to_string(),
            },
            None => conflict(&other.to_string()),
        },
    }
}

/// Names for the refusals the review explains in its own words.
fn refusal_code(error: &ContinuationError) -> Option<&'static str> {
    match error {
        ContinuationError::CaptureTooLarge { .. } | ContinuationError::PayloadTooLarge { .. } => {
            Some("move_too_large")
        }
        ContinuationError::UnsupportedEntry { kind, .. } => Some(match kind {
            UnsupportedKind::Symlink => "move_symlink",
            UnsupportedKind::Submodule => "move_submodule",
            UnsupportedKind::Filtered => "move_lfs",
        }),
        ContinuationError::CannotLeaveOut(_) => Some("move_leave_out"),
        _ => None,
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
    router_with(Services {
        cloud: Cloud::configured(),
        ..Services::default()
    })
}

/// The one route whose body may pass the app's JSON limit. The reader bounds it.
pub(crate) fn upload_router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{project}/continuations/{move_id}/bundle",
            put(transfer::upload).layer(DefaultBodyLimit::disable()),
        )
        .layer(axum::middleware::from_fn(crate::middleware::private))
}

fn router_with(services: Services) -> Router<Arc<AppCtx>> {
    source_routes()
        .merge(destination_routes())
        .merge(handoffs::routes())
        .layer(Extension(Arc::new(services)))
        .layer(axum::middleware::from_fn(crate::middleware::private))
}

fn source_routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{chat}/move", get(source::status))
        .route("/api/chats/{chat}/move/review", post(source::review))
        .route(
            "/api/chats/{chat}/move/export-stream",
            post(transfer::export),
        )
        .route(
            "/api/chats/{chat}/move/conversation",
            get(conversation::read),
        )
        .route("/api/chats/{chat}/move/remote", get(remotes::remote))
        .route(
            "/api/projects/{project}/clone-source",
            get(remotes::project_remote),
        )
        .route("/api/chats/{chat}/move/commit", post(source::commit))
        .route("/api/chats/{chat}/move/arrived", post(arrived::arrived))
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
}

fn destination_routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/projects/continuation-worker-id", get(worker_id))
        .route("/api/projects/clones", post(clones::start))
        .route("/api/projects/clones/{clone_id}", get(clones::status))
        .route(
            "/api/projects/clones/{clone_id}/cancel",
            post(clones::cancel),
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
}

#[cfg(test)]
mod requests_tests;
#[cfg(test)]
mod tests;
