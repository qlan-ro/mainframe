use super::{Cloud, configured};
use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
    routes::body::RequestJson,
};
use axum::{
    Extension, Router,
    body::Body,
    extract::{ConnectInfo, Request, State},
    http::{StatusCode, header},
    middleware::Next,
    response::Response,
    routing::{get, post},
};
use mainframe_branch_channel::{Device, Error, Grant, Kind, Peer, Side, transcript::Snapshot};
use serde::Deserialize;
use std::{convert::Infallible, net::SocketAddr, sync::Arc};

pub(super) fn routes() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/relay/device", get(key))
        .route("/api/relay/inviter", post(inviter))
        .route("/api/relay/view", post(view))
        .layer(axum::middleware::from_fn(local))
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

fn failure(error: Error) -> ApiError {
    match error {
        Error::KeyChanged => ApiError::Conflict(error.to_string()),
        _ => ApiError::Unavailable("Could not open the encrypted connection.".into()),
    }
}

async fn key(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let device = Device::load(&ctx.core.data_dir).await.map_err(failure)?;
    let key = device.public_key();
    let fingerprint = Device::fingerprint(&key).map_err(failure)?;
    Ok(ok(
        serde_json::json!({"publicKey":key,"fingerprint":fingerprint}),
    ))
}

#[derive(Deserialize)]
struct Verification {
    inviter: Peer,
    fingerprint: String,
}

async fn inviter(
    State(ctx): State<Arc<AppCtx>>,
    input: RequestJson<Verification>,
) -> Result<Response, ApiError> {
    let input = input.0?;
    let device = Device::load(&ctx.core.data_dir).await.map_err(failure)?;
    device
        .invite(&input.inviter, &input.fingerprint)
        .await
        .map_err(failure)?;
    Ok(ok(()))
}

async fn view(
    State(ctx): State<Arc<AppCtx>>,
    Extension(cloud): Extension<Option<Cloud>>,
    input: RequestJson<Grant>,
) -> Result<Response, ApiError> {
    let grant = input.0?;
    if grant.binding.kind != Kind::Share {
        return Err(ApiError::BadRequest("Choose a shared session.".into()));
    }
    let cloud = configured(cloud)?;
    let device = Device::load(&ctx.core.data_dir).await.map_err(failure)?;
    let channel = device
        .connect(&cloud.endpoint, &grant, Side::Viewer)
        .await
        .map_err(failure)?;
    let initial = (channel, Snapshot::default());
    let stream = futures_util::stream::unfold(initial, |(mut channel, mut last)| async move {
        let mut line = channel
            .next_frame(&mut last)
            .await
            .ok()?
            .unwrap_or_default();
        line.push(b'\n');
        Some((Ok::<_, Infallible>(line), (channel, last)))
    });
    let mut response = Response::new(Body::from_stream(stream));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        axum::http::HeaderValue::from_static("application/x-ndjson"),
    );
    Ok(response)
}
