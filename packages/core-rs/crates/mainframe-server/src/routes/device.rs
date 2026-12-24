//! `POST /api/device/activity`.
//!
//! Reports desktop foreground/background state to the push service so it can
//! gate mobile notifications. The body (`state: 'active' | 'idle'`) maps to a
//! serde enum; an invalid/absent state yields a fixed 400 message.

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use axum::{Extension, Router};
use mainframe_runtime::auth::TokenPayload;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok_empty};
use crate::routes::body::parse_body;

/// The desktop that reports without a device token.
const THIS_COMPUTER: &str = "this computer";

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum ActivityState {
    Active,
    Idle,
}

#[derive(Deserialize)]
struct ActivityBody {
    state: ActivityState,
}

async fn activity(
    State(ctx): State<Arc<AppCtx>>,
    device: Option<Extension<TokenPayload>>,
    body: Bytes,
) -> Response {
    let Some(parsed): Option<ActivityBody> = parse_body(&body) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "Invalid body: state must be \"active\" or \"idle\"",
        );
    };
    let active = matches!(parsed.state, ActivityState::Active);
    let desktop = device
        .as_ref()
        .map_or(THIS_COMPUTER, |device| &device.device_id);
    ctx.services.push.set_desktop_active(desktop, active);
    tracing::info!(
        state = if active { "active" } else { "idle" },
        "desktop activity state updated"
    );
    ok_empty()
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/device/activity", post(activity))
}
