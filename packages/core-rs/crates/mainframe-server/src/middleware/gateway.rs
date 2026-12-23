//! A project workspace answers only its gateway, on every HTTP and WebSocket route.

use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{Method, StatusCode};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router};
use mainframe_runtime::auth::gateway_key::{GATEWAY_KEY_HEADER, GatewayKey};
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::fail;

/// Wraps `app` when this daemon has a gateway key; other daemons are unchanged.
pub(crate) fn guard(app: Router<Arc<AppCtx>>, ctx: &AppCtx) -> Router<Arc<AppCtx>> {
    match ctx.core.gateway_key.clone() {
        Some(key) => app.layer(from_fn_with_state(key, require_gateway)),
        None => app,
    }
}

async fn require_gateway(
    State(key): State<GatewayKey>,
    mut request: Request,
    next: Next,
) -> Response {
    let presented = request.headers_mut().remove(GATEWAY_KEY_HEADER);
    if presented.is_some_and(|value| key.matches(value.as_bytes())) {
        return next.run(request).await;
    }
    let path = request.uri().path();
    // This daemon's own agents call it, each with a token `/mcp` checks itself.
    if request.method() == Method::POST && path == "/mcp" {
        return next.run(request).await;
    }
    if request.method() == Method::GET && path == "/health" {
        return Json(json!({ "status": "ok" })).into_response();
    }
    tracing::warn!(path, "request rejected: not from the workspace gateway");
    fail(StatusCode::UNAUTHORIZED, "Unauthorized")
}
