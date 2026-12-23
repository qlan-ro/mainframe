//! `/shared-bot`: the client surface of a daemon dedicated to one shared
//! specialist. It is mounted only when the worker is configured for it, and
//! every call is authorized by Cloud with the caller's bot access ticket.

use std::sync::Arc;

use axum::Router;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::routing::{get, post};

use crate::ctx::AppCtx;
use crate::respond::fail;

mod access;
mod control;
mod messages;
mod model;
mod sessions;

pub use access::{ConfigError, SharedBotConfig};
use access::{Denied, Gate};

const BODY_LIMIT: usize = 128 * 1024;

/// Checks the bearer ticket with Cloud on every call and hands the
/// introspected access to the handler.
async fn authorize(State(gate): State<Arc<Gate>>, mut request: Request, next: Next) -> Response {
    let ticket = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::to_owned);
    let checked = match ticket {
        Some(ticket) => gate.check(&ticket).await,
        None => Err(Denied::Unauthorized),
    };
    let mut response = match checked {
        Ok(access) => {
            request.extensions_mut().insert(Arc::new(access));
            next.run(request).await
        }
        Err(Denied::Unauthorized) => fail(StatusCode::UNAUTHORIZED, "Unauthorized"),
        Err(Denied::Ended) => fail(StatusCode::FORBIDDEN, "Your access to this bot has ended."),
        Err(Denied::Unavailable) => fail(
            StatusCode::SERVICE_UNAVAILABLE,
            "Bot access could not be checked. Try again.",
        ),
    };
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

/// The routes, or nothing when this daemon does not run a shared bot.
pub fn router(config: Option<SharedBotConfig>) -> Router<Arc<AppCtx>> {
    let Some(config) = config else {
        return Router::new();
    };
    let gate = Arc::new(Gate::new(config));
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
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .layer(from_fn_with_state(gate, authorize))
}

#[cfg(test)]
mod tests;
