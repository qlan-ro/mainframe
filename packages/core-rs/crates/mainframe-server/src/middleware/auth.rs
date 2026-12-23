//! Bearer-token gate with the loopback bypass. When `AUTH_TOKEN_SECRET` is unset
//! the middleware is a no-op, unless the daemon is strict. `/health` and the
//! three unauthenticated auth paths are always allowed. Loopback callers may
//! omit the token unless the daemon is strict; then only a loopback
//! `POST /api/auth/pair` with the local pairing key goes without one. Everyone
//! else must present a valid `Bearer <device token>`. Token lookup failures
//! return 503.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::header::AUTHORIZATION;
use axum::http::{Method, StatusCode};
use axum::middleware::Next;
use axum::response::Response;
use mainframe_runtime::auth::local_pairing::{LOCAL_PAIRING_HEADER, verify_local_pairing_key};
use mainframe_runtime::auth::{DeviceLookup, TokenPayload, validate_authed_token};
use mainframe_types::device::DeviceRow;

use crate::ctx::AppCtx;
use crate::db::Db;
use crate::net::is_loopback_request;
use crate::respond::fail;

const UNAUTHENTICATED_PATHS: [&str; 3] = [
    "/api/auth/confirm",
    "/api/auth/status",
    "/api/auth/pair-status",
];

/// `POST /api/automation-webhooks/:hookId` is auth-exempt BY PATH (external
/// senders can't hold a device token; HMAC verifies them).
/// Exactly one non-empty segment after the prefix, so nothing else under
/// `/api/automation*` rides the exemption.
pub(super) fn is_webhook_ingress(path: &str) -> bool {
    path.strip_prefix("/api/automation-webhooks/")
        .is_some_and(|rest| !rest.is_empty() && !rest.contains('/'))
}

struct RepoLookup<'a>(&'a mainframe_db::DevicesRepository);

impl DeviceLookup for RepoLookup<'_> {
    type Error = mainframe_db::DbError;

    fn find_by_device_id(&self, device_id: &str) -> Result<Option<DeviceRow>, Self::Error> {
        self.0.find_by_device_id(device_id)
    }

    fn record_activity(&self, row: &DeviceRow) {
        let device = &row.device;
        let cutoff =
            mainframe_types::time::to_iso8601(chrono::Utc::now() - chrono::TimeDelta::minutes(1));
        if device.last_seen.as_ref().is_some_and(|seen| seen > &cutoff) {
            return;
        }
        if let Err(err) = self.0.update_last_seen(&device.device_id) {
            tracing::warn!(device_id = device.device_id, error = %err, "Last seen write failed");
        }
    }
}

pub(crate) async fn validate_device_token(
    db: &Db,
    secret: String,
    token: String,
) -> Result<Option<TokenPayload>, mainframe_db::DbError> {
    db.call(move |mgr| validate_authed_token(&secret, &token, &RepoLookup(&mgr.devices)))
        .await
}

pub(crate) fn auth_unavailable(err: &mainframe_db::DbError) -> Response {
    tracing::error!(error = %err, "Device authentication lookup failed");
    fail(
        StatusCode::SERVICE_UNAVAILABLE,
        "Authentication unavailable",
    )
}

fn bearer_token(req: &Request) -> Option<String> {
    let header = req.headers().get(AUTHORIZATION)?.to_str().ok()?;
    header.strip_prefix("Bearer ").map(str::to_string)
}

fn has_local_pairing_key(req: &Request, secret: &str) -> bool {
    req.method() == Method::POST
        && req.uri().path() == "/api/auth/pair"
        && req
            .headers()
            .get(LOCAL_PAIRING_HEADER)
            .and_then(|key| key.to_str().ok())
            .is_some_and(|key| verify_local_pairing_key(secret, key))
}

/// A rejected request never reaches the route handler, so this is the only
/// place a 401 leaves server-side evidence. Never logs the token, the
/// `Authorization` header, or the forwarded-IP chain.
fn unauthorized(path: &str, reason: &str) -> Response {
    tracing::warn!(path, reason, "request rejected: unauthenticated");
    fail(StatusCode::UNAUTHORIZED, "Unauthorized")
}

/// `createAuthMiddleware(secret, db.devices)` as an axum `from_fn_with_state`
/// layer over the HTTP routes (never the WS upgrade — that authenticates via the
/// token query param in `websocket.rs`).
pub(crate) async fn auth_middleware(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    if path == "/health" || UNAUTHENTICATED_PATHS.contains(&path) || is_webhook_ingress(path) {
        return next.run(req).await;
    }
    let Some(secret) = ctx.core.auth_secret.clone() else {
        return if ctx.core.strict_auth {
            unauthorized(path, "strict daemon without a secret")
        } else {
            next.run(req).await
        };
    };

    let loopback = is_loopback_request(peer, req.headers());
    if loopback && has_local_pairing_key(&req, &secret) {
        return next.run(req).await;
    }
    if loopback && !ctx.core.strict_auth {
        if let Some(token) = bearer_token(&req) {
            match validate_device_token(&ctx.core.db, secret, token).await {
                Ok(Some(payload)) => {
                    req.extensions_mut().insert(payload);
                }
                Ok(None) => {}
                Err(err) => return auth_unavailable(&err),
            }
        }
        return next.run(req).await;
    }

    let path = path.to_string();
    let Some(token) = bearer_token(&req) else {
        return unauthorized(&path, "missing bearer");
    };
    let payload = match validate_device_token(&ctx.core.db, secret, token).await {
        Ok(Some(payload)) => payload,
        Ok(None) => return unauthorized(&path, "invalid token"),
        Err(err) => return auth_unavailable(&err),
    };
    req.extensions_mut().insert(payload);
    next.run(req).await
}
