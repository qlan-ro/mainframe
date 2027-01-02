//! `/shared-bot`: the client surface of a daemon dedicated to one shared
//! specialist. It is mounted only when the worker is configured for it, and
//! every call is authorized by Cloud with the caller's bot access ticket.

use std::sync::Arc;

use axum::body::{Body, to_bytes};
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Extension, Router};

use crate::ctx::AppCtx;
use crate::respond::fail;

mod access;
mod config;
mod control;
mod ended;
mod messages;
mod model;
mod rows;
mod sessions;

use access::{Denied, Gate};
pub use config::{ConfigError, SharedBotConfig};

const BODY_LIMIT: usize = 128 * 1024;

fn refuse(denied: Denied) -> Response {
    match denied {
        Denied::Unauthorized => fail(StatusCode::UNAUTHORIZED, "Unauthorized"),
        Denied::Ended => fail(StatusCode::FORBIDDEN, "Your access to this bot has ended."),
        Denied::Unavailable => fail(
            StatusCode::SERVICE_UNAVAILABLE,
            "Bot access could not be checked. Try again.",
        ),
    }
}

/// Takes the whole body before it asks Cloud, so that a slow one can't outlast the access.
async fn admit(gate: &Gate, request: Request) -> Result<Request, Response> {
    let (mut parts, body) = request.into_parts();
    let body = to_bytes(body, BODY_LIMIT)
        .await
        .map_err(|_| fail(StatusCode::PAYLOAD_TOO_LARGE, "This message is too large."))?;
    let access = gate.admit(&parts.headers).await.map_err(refuse)?;
    parts.extensions.insert(Arc::new(access));
    Ok(Request::from_parts(parts, Body::from(body)))
}

/// Checks the bearer ticket with Cloud on every call and hands the
/// introspected access to the handler.
async fn authorize(State(gate): State<Arc<Gate>>, request: Request, next: Next) -> Response {
    let mut response = match admit(&gate, request).await {
        Ok(request) => next.run(request).await,
        Err(refused) => refused,
    };
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

/// The bot's agent runs beside this daemon and could reach its port, so only routes that ask for
/// a ticket or that agent's own token answer.
pub(crate) async fn confine(request: Request, next: Next) -> Response {
    let path = request.uri().path();
    if path.starts_with("/shared-bot/") || matches!(path, "/mcp" | "/health") {
        return next.run(request).await;
    }
    fail(StatusCode::NOT_FOUND, "Not found")
}

/// The routes, or nothing when this daemon does not run a shared bot.
pub fn router(ctx: &Arc<AppCtx>, config: Option<SharedBotConfig>) -> Router<Arc<AppCtx>> {
    let Some(config) = config else {
        return Router::new();
    };
    let gate = Arc::new(Gate::new(config));
    ended::watch(ctx, Arc::clone(&gate));
    Router::new()
        .route("/shared-bot/sessions", get(sessions::list))
        .route("/shared-bot/sessions/{id}", get(sessions::read))
        .route("/shared-bot/sessions/{id}/stop", post(control::stop))
        .route(
            "/shared-bot/sessions/{id}/permission",
            post(control::answer),
        )
        .route(
            "/shared-bot/sessions/{id}/permission/{permission_id}",
            get(control::review),
        )
        .route("/shared-bot/messages", post(messages::send))
        .layer(Extension(Arc::clone(&gate)))
        .layer(from_fn_with_state(gate, authorize))
}

#[cfg(test)]
mod tests;
