//! Paired devices: listing, removal, and the push token each one registers.

use super::*;

#[derive(Deserialize)]
struct RegisterPushBody {
    #[serde(rename = "deviceId")]
    device_id: String,
    #[serde(rename = "pushToken")]
    push_token: String,
}

pub(super) async fn register_push(
    State(ctx): State<Arc<AppCtx>>,
    auth: Option<Extension<TokenPayload>>,
    body: Bytes,
) -> Response {
    let Some(Extension(auth)) = auth else {
        return fail(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    let Some(parsed): Option<RegisterPushBody> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Missing deviceId or pushToken");
    };
    if parsed.device_id.is_empty() || parsed.push_token.is_empty() {
        return fail(StatusCode::BAD_REQUEST, "Missing deviceId or pushToken");
    }
    if parsed.device_id != auth.device_id {
        return fail(StatusCode::FORBIDDEN, "Device mismatch");
    }
    let (device_id, push_token) = (parsed.device_id.clone(), parsed.push_token.clone());
    let saved = ctx
        .core
        .db
        .call(move |db| db.devices.set_push_token(&device_id, &push_token))
        .await;
    match saved {
        Ok(true) => {
            let push = &ctx.services.push;
            push.register_device(&parsed.device_id, &parsed.push_token);
            ok_empty()
        }
        Ok(false) => fail(StatusCode::NOT_FOUND, "Device not paired"),
        Err(err) => crate::async_err::internal_error("save push token", &err),
    }
}

/// A device forgetting its own push token, as a phone does before it removes this daemon.
pub(super) async fn unregister_push(
    State(ctx): State<Arc<AppCtx>>,
    auth: Option<Extension<TokenPayload>>,
) -> Response {
    let Some(Extension(auth)) = auth else {
        return fail(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    let device_id = auth.device_id.clone();
    let cleared = ctx
        .core
        .db
        .call(move |db| db.devices.clear_push_token(&device_id, None))
        .await;
    if let Err(err) = cleared {
        return crate::async_err::internal_error("clear push token", &err);
    }
    ctx.services.push.unregister_device(&auth.device_id);
    ok_empty()
}

pub(super) async fn list_devices(State(ctx): State<Arc<AppCtx>>) -> Response {
    match ctx.core.db.call(|db| db.devices.get_all()).await {
        Ok(devices) => ok(devices),
        Err(err) => crate::async_err::internal_error("list devices", &err),
    }
}

pub(super) async fn delete_device(
    State(ctx): State<Arc<AppCtx>>,
    axum::extract::Path(device_id): axum::extract::Path<String>,
) -> Response {
    let did = device_id.clone();
    if let Err(err) = ctx.core.db.call(move |db| db.devices.remove(&did)).await {
        return crate::async_err::internal_error("remove device", &err);
    }
    ctx.services.push.unregister_device(&device_id);
    ok_empty()
}
