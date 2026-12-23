//! This device's relay identity: invitations it can prove and devices a person confirmed.
use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
    routes::body::RequestJson,
};
use axum::{
    Json, Router,
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::{Next, from_fn},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use mainframe_branch_channel::{
    Device, Error, Invitation, Peer, PeerIds, Refusal, Side, Unverified,
};
use mainframe_db::{branch_sources, person_handoffs};
use serde::Deserialize;
use serde_json::json;
use std::{collections::HashSet, net::SocketAddr, sync::Arc};

/// Invitations and streams use the key of this computer. Confirmations also reach a paired worker,
/// because the keys it trusts live there.
pub(super) fn routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/relay/device", get(key))
        .route("/api/relay/invitations", post(invite))
        .route("/api/relay/invitations/forget", post(forget))
        .route("/api/relay/inviter", post(accept))
        .route("/api/relay/view", post(super::viewer::view))
        .route("/api/relay/distrust", post(distrust))
        .layer(from_fn(local))
        .route("/api/relay/unverified", get(unverified))
        .route("/api/relay/trust", post(trust))
        .route("/api/relay/trusted", get(trusted))
        .layer(from_fn(guard))
}

async fn local(ConnectInfo(peer): ConnectInfo<SocketAddr>, req: Request, next: Next) -> Response {
    if !crate::net::is_loopback_request(peer, req.headers()) {
        return crate::respond::fail(
            StatusCode::FORBIDDEN,
            "Open this connection on the local device.",
        );
    }
    next.run(req).await
}

fn allowed(peer: SocketAddr, headers: &HeaderMap) -> bool {
    if crate::net::is_loopback_request(peer, headers) {
        return crate::external_mcp::auth::local_request(peer, headers, true);
    }
    headers
        .get(header::ORIGIN)
        .is_none_or(|origin| crate::cors_origin::is_allowed_origin(origin.to_str().ok()))
}

fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json"))
}

/// A page in a browser can reach loopback, so only the app's own origins may use these routes.
async fn guard(ConnectInfo(peer): ConnectInfo<SocketAddr>, req: Request, next: Next) -> Response {
    if !allowed(peer, req.headers()) {
        return crate::respond::fail(StatusCode::FORBIDDEN, "This origin is not allowed.");
    }
    if req.method() == Method::POST && !is_json(req.headers()) {
        return crate::respond::fail(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Send JSON.");
    }
    next.run(req).await
}

pub(super) fn failure(error: Error) -> ApiError {
    match error {
        Error::Invitation => ApiError::Unprocessable(error.to_string()),
        Error::NotWaiting => ApiError::NotFound(error.to_string()),
        _ => ApiError::Unavailable("Could not open the encrypted connection.".into()),
    }
}

/// Answers 409 with the code to compare, or falls back to an ordinary failure.
pub(crate) fn refusal(error: Error) -> Result<Response, ApiError> {
    let message = error.to_string();
    let (reason, refusal) = match error {
        Error::Unverified(refusal) => ("unverified", refusal),
        Error::WaitingForOwner(refusal) => ("waiting-for-owner", refusal),
        other => return Err(failure(other)),
    };
    let Refusal { code, peer } = *refusal;
    let body = json!({"success":false,"error":message,"reason":reason,"code":code,"peer":peer});
    Ok((StatusCode::CONFLICT, Json(body)).into_response())
}

pub(crate) async fn device(ctx: &AppCtx) -> Result<Device, ApiError> {
    Device::load(&ctx.core.data_dir).await.map_err(failure)
}

async fn key(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let key = device(&ctx).await?.public_key();
    Ok(ok(json!({"publicKey":key})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Invite {
    project_id: String,
    inviter: PeerIds,
}

async fn invite(
    State(ctx): State<Arc<AppCtx>>,
    input: RequestJson<Invite>,
) -> Result<Response, ApiError> {
    let input = input.0?;
    let device = device(&ctx).await?;
    let invited = device.invite(input.project_id, input.inviter).await;
    Ok(ok(invited.map_err(failure)?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Forget {
    proof: String,
}

async fn forget(
    State(ctx): State<Arc<AppCtx>>,
    input: RequestJson<Forget>,
) -> Result<Response, ApiError> {
    let input = input.0?;
    let device = device(&ctx).await?;
    device.forget(input.proof).await.map_err(failure)?;
    Ok(ok(()))
}

async fn accept(
    State(ctx): State<Arc<AppCtx>>,
    input: RequestJson<Invitation>,
) -> Result<Response, ApiError> {
    let input = input.0?;
    let reply = device(&ctx).await?.accept(input).await;
    Ok(ok(reply.map_err(failure)?))
}

/// Everything on a personal worker. On a project worker, only viewers of the shares published from it
/// and recipients of the chats offered from it.
async fn visible(ctx: &AppCtx, device: &Device) -> Result<Vec<Unverified>, ApiError> {
    let mut items = device.unverified().await.map_err(failure)?;
    if !ctx.core.personal_worker {
        let own = ctx.core.db.call(|db| {
            let shares = branch_sources::list(db.connection())?;
            let offers = person_handoffs::outgoing(db.connection())?;
            Ok((
                shares.into_iter().map(|s| s.source_id).collect(),
                offers.into_iter().filter_map(|o| o.offer_id).collect(),
            ))
        });
        let (shares, offers): (HashSet<String>, HashSet<String>) = own.await?;
        let holds = |own: &HashSet<String>, id: &Option<String>| {
            id.as_ref().is_some_and(|id| own.contains(id))
        };
        items.retain(|item| {
            item.role == Side::Viewer
                && (holds(&shares, &item.source_id) || holds(&offers, &item.handoff_id))
        });
    }
    Ok(items)
}

async fn unverified(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let device = device(&ctx).await?;
    Ok(ok(visible(&ctx, &device).await?))
}

async fn trust(
    State(ctx): State<Arc<AppCtx>>,
    input: RequestJson<Peer>,
) -> Result<Response, ApiError> {
    let peer = input.0?;
    let device = device(&ctx).await?;
    if !visible(&ctx, &device)
        .await?
        .iter()
        .any(|item| item.peer == peer)
    {
        return Err(failure(Error::NotWaiting));
    }
    device.trust(peer).await.map_err(failure)?;
    Ok(ok(()))
}

/// The owner's paired devices may look. A project worker answers only on its own computer.
async fn trusted(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    if !ctx.core.personal_worker && !crate::net::is_loopback_request(from, &headers) {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "Open this list on the worker itself.",
        ));
    }
    let devices = device(&ctx).await?.trusted().await.map_err(failure)?;
    Ok(ok(devices))
}

/// Ends every stream to the device. It has to be confirmed again before a new one.
async fn distrust(
    State(ctx): State<Arc<AppCtx>>,
    input: RequestJson<Peer>,
) -> Result<Response, ApiError> {
    let removed = device(&ctx).await?.distrust(input.0?).await;
    let removed = removed.map_err(failure)?;
    Ok(ok(json!({ "removed": removed })))
}

#[cfg(test)]
mod tests;
