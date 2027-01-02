//! `/api/restart-work`: what the desktop app would stop when it restarts to finish an update.
//!
//! `GET` counts it. `POST` holds new work and counts in one step, so nothing can start between the count the person saw
//! and the restart. The hold ends with this process, on `DELETE`, or by itself after `LIMIT`.

use std::collections::HashSet;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, Request, State};
use axum::http::StatusCode;
use axum::middleware::{Next, from_fn_with_state};
use axum::response::{IntoResponse, Json, Response};
use axum::routing::{get, post};
use serde::{Deserialize, Serialize};

use crate::ctx::AppCtx;
use crate::external_mcp::auth::local_request;
use crate::routes::body::parse_body;

/// Longer than the app waits for this process to stop.
const LIMIT: Duration = Duration::from_secs(30);

#[derive(Serialize)]
struct RestartWork {
    pid: u32,
    count: usize,
}

#[derive(Deserialize)]
struct Expected {
    expected: usize,
}

pub fn router(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    let hold = Router::new()
        .route("/api/restart-work", post(hold).delete(release))
        .route_layer(from_fn_with_state(Arc::clone(ctx), this_computer_only));
    Router::new()
        .route("/api/restart-work", get(count))
        .merge(hold)
}

async fn this_computer_only(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if local_request(peer, request.headers(), Some(&ctx.core.page_origins)) {
        next.run(request).await
    } else {
        StatusCode::FORBIDDEN.into_response()
    }
}

async fn count(State(ctx): State<Arc<AppCtx>>) -> Response {
    match working(&ctx).await {
        Some(work) => Json(work).into_response(),
        None => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

async fn hold(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(Expected { expected }) = parse_body(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if let Some(runs) = &ctx.services.automations {
        runs.hold_work(LIMIT);
    }
    ctx.chat.chat_manager.hold_work(LIMIT);
    match working(&ctx).await {
        Some(work) if work.count == expected => Json(work).into_response(),
        other => {
            release_work(&ctx);
            match other {
                Some(work) => (StatusCode::CONFLICT, Json(work)).into_response(),
                None => StatusCode::SERVICE_UNAVAILABLE.into_response(),
            }
        }
    }
}

async fn release(State(ctx): State<Arc<AppCtx>>) -> StatusCode {
    release_work(&ctx);
    StatusCode::NO_CONTENT
}

fn release_work(ctx: &AppCtx) {
    ctx.chat.chat_manager.release_work();
    if let Some(runs) = &ctx.services.automations {
        runs.release_work();
    }
}

async fn working(ctx: &AppCtx) -> Option<RestartWork> {
    Some(RestartWork {
        pid: std::process::id(),
        count: working_ids(ctx).await?.len(),
    })
}

/// The chats and automation runs that work now, by id.
pub(super) async fn working_ids(ctx: &AppCtx) -> Option<HashSet<String>> {
    let runs = ctx.services.automations.as_ref()?.working_runs();
    let runs = runs.await.ok()?;
    let manager = ctx.chat.chat_manager.clone();
    let sessions = tokio::task::spawn_blocking(move || manager.working_sessions());
    let mut work = sessions.await.ok()?.ok()?;
    work.extend(runs);
    Some(work)
}

#[cfg(test)]
#[path = "restart_tests.rs"]
mod tests;
