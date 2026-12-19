use crate::{ctx::AppCtx, respond::ApiError};
use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::http::{HeaderValue, StatusCode, header};
use axum::routing::{get, post};
use mainframe_git::ContinuationError;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

mod destination;
mod source;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Receipt {
    move_id: String,
    fingerprint: String,
}

impl Receipt {
    fn check(&self) -> Result<(), ApiError> {
        if !(21..=64).contains(&self.move_id.len())
            || !self
                .move_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            || self.fingerprint.len() != 64
            || !self.fingerprint.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(invalid("Invalid move reference."));
        }
        Ok(())
    }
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

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{chat}/move", get(source::status))
        .route("/api/chats/{chat}/move/review", post(source::review))
        .route("/api/chats/{chat}/move/export", post(source::export))
        .route("/api/chats/{chat}/move/commit", post(source::commit))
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
        .layer(axum::middleware::map_response(
            |mut response: axum::response::Response| async move {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            },
        ))
}

#[cfg(test)]
mod tests;
