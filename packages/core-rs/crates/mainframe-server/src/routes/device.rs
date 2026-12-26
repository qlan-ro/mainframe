//! Desktop activity and paired-device notification preferences and answers.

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
    Router::new()
        .route("/api/device/activity", post(activity))
        .route(
            "/api/device/request-previews",
            axum::routing::get(get_previews).put(put_previews),
        )
        .route("/api/device/request-answer", post(answer))
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Previews {
    enabled: bool,
}

async fn get_previews(
    State(ctx): State<Arc<AppCtx>>,
    device: Option<Extension<TokenPayload>>,
) -> Response {
    preferences(ctx, device, None).await
}

async fn put_previews(
    State(ctx): State<Arc<AppCtx>>,
    device: Option<Extension<TokenPayload>>,
    body: Bytes,
) -> Response {
    let Some(parsed): Option<Previews> = parse_body(&body) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "Choose whether to show request details.",
        );
    };
    preferences(ctx, device, Some(parsed.enabled)).await
}

async fn preferences(
    ctx: Arc<AppCtx>,
    device: Option<Extension<TokenPayload>>,
    change: Option<bool>,
) -> Response {
    let Some(Extension(device)) = device else {
        return fail(StatusCode::UNAUTHORIZED, "Pair this device first.");
    };
    let push = ctx.services.push.clone();
    match ctx
        .core
        .db
        .call(move |db| {
            let enabled = db.devices.request_previews(&device.device_id, change)?;
            if let Some(value) = enabled {
                push.set_previews(&device.device_id, value);
            }
            Ok(enabled)
        })
        .await
    {
        Ok(Some(enabled)) => crate::respond::ok(Previews { enabled }),
        Ok(None) => fail(StatusCode::UNAUTHORIZED, "Pair this device first."),
        Err(err) => crate::async_err::internal_error("request previews", &err),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Action {
    AllowOnce,
    Reject,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Answer {
    worker_id: String,
    chat_id: String,
    request_id: String,
    action: Action,
    command: Option<String>,
}

async fn answer(
    State(ctx): State<Arc<AppCtx>>,
    device: Option<Extension<TokenPayload>>,
    body: Bytes,
) -> Response {
    use mainframe_types::adapter::ControlBehavior;
    let Some(Extension(device)) = device else {
        return fail(StatusCode::UNAUTHORIZED, "Pair this device first.");
    };
    let Some(answer): Option<Answer> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid answer.");
    };
    if !ctx
        .services
        .push
        .offered(&device.device_id, &answer.worker_id, &answer.request_id)
    {
        return fail(StatusCode::FORBIDDEN, "Open the session to answer.");
    }
    let behavior = match answer.action {
        Action::AllowOnce => ControlBehavior::Allow,
        Action::Reject => ControlBehavior::Deny,
    };
    if ctx
        .chat
        .chat_manager
        .answer_notice(
            &answer.chat_id,
            &answer.request_id,
            behavior,
            answer.command.as_deref(),
        )
        .await
    {
        ok_empty()
    } else {
        fail(StatusCode::CONFLICT, "Check the request in the session.")
    }
}
