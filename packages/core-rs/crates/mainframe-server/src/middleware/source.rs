//! Checks the `Origin` and `Host` of a request before any HTTP route runs or a
//! WebSocket opens.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::header::ORIGIN;
use axum::http::{Method, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

use super::auth::is_webhook_ingress;
use crate::cors_origin::is_own_origin;
use crate::ctx::AppCtx;
use crate::net::{has_local_host, is_loopback_request};
use crate::respond::fail;

/// Files of a saved artifact. Its page runs in a sandbox, so its own requests carry the origin `null`.
const SANDBOXED_FILES: &str = "/api/artifact-preview/";
/// Cloud checks the caller's ticket on every call here, also on this machine.
const SHARED_BOT: &str = "/shared-bot/";

/// Native clients (the CLI, curl, the phone app's requests) send no `Origin`. Webhook
/// senders are verified by signature in their route.
pub(crate) async fn check_source(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    if is_webhook_ingress(path) {
        return next.run(req).await;
    }
    if !origin_allowed(&req, &ctx, ctx.core.needs_token(peer, req.headers())) {
        return refused(path, "Origin not allowed");
    }
    // A local request also names this machine.
    let is_local = ctx.core.auth_secret.is_none() || is_loopback_request(peer, req.headers());
    if is_local && !path.starts_with(SHARED_BOT) && !has_local_host(req.headers()) {
        return refused(path, "Host not allowed");
    }
    next.run(req).await
}

fn origin_allowed(req: &Request, ctx: &AppCtx, needs_token: bool) -> bool {
    let Some(origin) = req.headers().get(ORIGIN) else {
        return true;
    };
    let Ok(origin) = origin.to_str() else {
        return false;
    };
    ctx.core.page_origins.allows(origin, needs_token)
        || is_own_origin(origin, req.headers())
        || (origin == "null"
            && req.method() == Method::GET
            && req.uri().path().starts_with(SANDBOXED_FILES))
}

fn refused(path: &str, reason: &str) -> Response {
    tracing::warn!(path, reason, "request rejected");
    fail(StatusCode::FORBIDDEN, reason)
}
