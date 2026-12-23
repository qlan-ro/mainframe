//! Who may use voice. The daemon's own auth lets any local process in without
//! a token, and a local agent must not spend the user's voice money that way.
//!
//! So a caller over trusted loopback needs the app's token, which is derived
//! from the owner-only auth secret. A device token does not count there: any
//! local process can pair itself over loopback. It counts for a remote caller,
//! and on a strict daemon, where pairing itself needs the owner's key.
//!
//! A project worker offers no voice at all: other people's work runs there, and
//! the key belongs to one person.
//!
//! What this does not stop: a process running as the same user that means to
//! get in. It can read the auth secret from the owner-only `config.json`, or
//! pair itself and forge `X-Forwarded-For`, since a tunnel's connection is
//! loopback too. Closing that needs a secret the user's own processes cannot
//! read, such as a keychain item bound to the signed app.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::HeaderMap;
use axum::http::header::AUTHORIZATION;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use mainframe_runtime::auth::TokenPayload;
use mainframe_runtime::auth::local_voice::verify_local_voice_token;

use super::error::VoiceError;
use crate::ctx::AppCtx;
use crate::net::is_loopback_request;

fn holds_app_token(ctx: &AppCtx, headers: &HeaderMap) -> bool {
    let Some(secret) = ctx.core.auth_secret.as_deref() else {
        return false;
    };
    headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .is_some_and(|token| verify_local_voice_token(secret, token))
}

pub(crate) async fn voice_gate(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if !ctx.core.personal_worker {
        tracing::warn!("voice request rejected: not a personal worker");
        return VoiceError::AccessDenied.into_response();
    }
    let trusted_loopback = !ctx.core.strict_auth && is_loopback_request(peer, request.headers());
    let allowed = if trusted_loopback {
        holds_app_token(&ctx, request.headers())
    } else {
        request.extensions().get::<TokenPayload>().is_some()
    };
    if allowed {
        return next.run(request).await;
    }
    tracing::warn!("voice request rejected: no app or device token");
    VoiceError::AccessDenied.into_response()
}
