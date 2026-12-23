//! Whether a caller may act for the user where a local process may not. The
//! daemon's own auth lets any local process in without a token.
//!
//! So a caller over trusted loopback needs a token of the app, which is derived
//! from the owner-only auth secret. A device token does not count there: any
//! local process can pair itself over loopback. It counts for a remote caller,
//! and on a strict daemon, where pairing itself needs the owner's key.
//!
//! A tunnel's connection is loopback too, so any local process can pair itself
//! and forge `X-Forwarded-For` to look remote. [`is_app`] therefore does not ask
//! where a caller is.
//!
//! What this does not stop: a process running as the same user that reads the
//! auth secret from the owner-only `config.json`. Closing that needs a secret
//! the user's own processes cannot read, such as a keychain item bound to the
//! signed app.

use std::net::SocketAddr;

use axum::http::HeaderMap;
use axum::http::header::AUTHORIZATION;

use crate::ctx::AppCtx;
use crate::net::is_loopback_request;

/// Checks a token against the auth secret, for one purpose.
pub(crate) type VerifyToken = fn(secret: &str, token: &str) -> bool;

pub(crate) fn is_app_or_device(
    ctx: &AppCtx,
    peer: SocketAddr,
    headers: &HeaderMap,
    has_device_token: bool,
    verify: VerifyToken,
) -> bool {
    if is_loopback_request(peer, headers) {
        is_app(ctx, headers, has_device_token, verify)
    } else {
        has_device_token
    }
}

/// Whether the caller has the app's token or, on a strict daemon, a paired
/// device's.
pub(crate) fn is_app(
    ctx: &AppCtx,
    headers: &HeaderMap,
    has_device_token: bool,
    verify: VerifyToken,
) -> bool {
    if ctx.core.strict_auth {
        return has_device_token;
    }
    let token = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    let secret = ctx.core.auth_secret.as_deref();
    secret
        .zip(token)
        .is_some_and(|(secret, token)| verify(secret, token))
}
