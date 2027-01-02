//! Who may use voice. The daemon's own auth lets any local process in without
//! a token, and a local agent must not spend the user's voice money that way.
//!
//! A project worker offers no voice at all: other people's work runs there, and
//! the key belongs to one person.
//!
//! `local_app` says who may, and what that does not stop.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use mainframe_runtime::auth::TokenPayload;
use mainframe_runtime::auth::local_voice::verify_local_voice_token;

use super::error::VoiceError;
use crate::ctx::AppCtx;
use crate::local_app::is_app_or_device;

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
    let device = request.extensions().get::<TokenPayload>();
    let has_device_token = device.is_some_and(|device| !device.unproven);
    let allowed = is_app_or_device(
        &ctx,
        peer,
        request.headers(),
        has_device_token,
        verify_local_voice_token,
    );
    if allowed {
        return next.run(request).await;
    }
    tracing::warn!("voice request rejected: no app or device token");
    VoiceError::AccessDenied.into_response()
}
