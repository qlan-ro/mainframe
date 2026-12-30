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
    let push = Arc::clone(&ctx.services.push);
    // In the DB closure, memory keeps the database's order and outlives a dropped request.
    let saved = ctx
        .core
        .db
        .call(move |db| {
            let saved = db
                .devices
                .set_push_token(&parsed.device_id, &parsed.push_token)?;
            if saved {
                let enabled = db
                    .devices
                    .request_previews(&parsed.device_id, None)?
                    .unwrap_or(false);
                push.set_previews(&parsed.device_id, enabled);
                push.register_device(&parsed.device_id, &parsed.push_token);
            }
            Ok(saved)
        })
        .await;
    match saved {
        Ok(true) => ok_empty(),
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
    let push = Arc::clone(&ctx.services.push);
    let cleared = ctx
        .core
        .db
        .call(move |db| {
            db.devices.clear_push_token(&auth.device_id, None)?;
            push.unregister_device(&auth.device_id);
            Ok(())
        })
        .await;
    match cleared {
        Ok(()) => ok_empty(),
        Err(err) => crate::async_err::internal_error("clear push token", &err),
    }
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
    let push = Arc::clone(&ctx.services.push);
    let removed_tx = ctx.infra.removed_devices.clone();
    let removed = ctx
        .core
        .db
        .call(move |db| {
            db.devices.remove(&device_id)?;
            push.unregister_device(&device_id);
            let _ = removed_tx.send(device_id);
            Ok(())
        })
        .await;
    match removed {
        Ok(()) => ok_empty(),
        Err(err) => crate::async_err::internal_error("remove device", &err),
    }
}
