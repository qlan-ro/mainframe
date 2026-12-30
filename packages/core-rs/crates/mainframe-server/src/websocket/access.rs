//! Who may open a WebSocket, and for how long.

use std::net::SocketAddr;

use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use tokio::sync::broadcast;

use crate::ctx::AppCtx;
use crate::middleware::auth::{auth_unavailable, validate_device_token};
use crate::net::is_loopback_request;

/// The paired device a socket was opened for, with the removals announced
/// since. `None` for a caller that needed no token.
#[derive(Debug)]
pub(crate) struct SocketAccess(Option<(String, broadcast::Receiver<String>)>);

impl SocketAccess {
    /// Resolves once the device is removed. A socket that missed announcements
    /// ends too: its client reconnects, and the upgrade checks it again.
    pub(crate) async fn revoked(&mut self) {
        let Some((device, removed)) = &mut self.0 else {
            return std::future::pending().await;
        };
        while removed.recv().await.is_ok_and(|id| id != *device) {}
    }
}

/// The token check of an upgrade that passed `middleware/source.rs`. It applies only when
/// a secret is configured and the client isn't on this machine.
pub(crate) async fn authenticate_ws_upgrade(
    ctx: &AppCtx,
    peer: &SocketAddr,
    headers: &HeaderMap,
    token: Option<String>,
) -> Result<SocketAccess, Response> {
    let secret = ctx.core.auth_secret.clone();
    if !ctx.core.strict_auth && (secret.is_none() || is_loopback_request(*peer, headers)) {
        return Ok(SocketAccess(None));
    }
    // Before the lookup, so a removal right after it is still heard.
    let removed = ctx.infra.removed_devices.subscribe();
    if let (Some(token), Some(secret)) = (token, secret)
        && let Some(device) = validate_device_token(&ctx.core.db, secret, token)
            .await
            .map_err(|err| auth_unavailable(&err))?
    {
        return Ok(SocketAccess(Some((device.device_id, removed))));
    }
    tracing::warn!("WebSocket upgrade rejected");
    Err((StatusCode::UNAUTHORIZED, "Unauthorized").into_response())
}
