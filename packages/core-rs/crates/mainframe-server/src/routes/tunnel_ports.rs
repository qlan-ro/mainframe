//! Per-port quick tunnels for the localhost chips.
//!
//! Five endpoints under `/api/tunnel/ports`, driving `ctx.infra.port_tunnels`:
//! list, start, stop (for every consumer), release (one consumer) and verify
//! (re-check a tunnel's DNS). Kept
//! out of `tunnel.rs`, which owns the single `daemon`-labelled remote-access
//! tunnel and its persisted config; these tunnels are ephemeral and per-chat.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_launch::{
    PortTunnelRegistry, PortTunnelRelease, PortTunnelRequest, PortTunnelScope, TunnelStartError,
};
use mainframe_types::events::OriginScheme;
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, fail, ok, ok_empty};
use crate::routes::body::parse_body;

/// Ports below 1024 are privileged and never a dev server; the client applies
/// the same floor in `isTunnelEligiblePort` (`@qlan-ro/mainframe-types`).
const MIN_PORT: u16 = 1024;

/// A consumer id is a client's own handle for one of its tabs. This bounds
/// the length of each id; the number of holders is bounded by
/// `MAX_PORT_TUNNEL_HOLDERS` in the registry.
const MAX_CONSUMER_ID_LEN: usize = 200;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartBody {
    port: u16,
    chat_id: String,
    /// Who is showing the tunnel. Optional and additive: a start without one
    /// pins the tunnel until an explicit stop, as before consumers existed.
    consumer_id: Option<String>,
    /// The dev server's scheme, `http` (the default) or `https`. Optional and
    /// additive: an older client never sends it and gets an HTTP origin.
    scheme: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseBody {
    port: u16,
    consumer_id: String,
}

fn parse_scheme(scheme: Option<&str>) -> Option<OriginScheme> {
    match scheme {
        None | Some("http") => Some(OriginScheme::Http),
        Some("https") => Some(OriginScheme::Https),
        Some(_) => None,
    }
}

fn valid_consumer_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= MAX_CONSUMER_ID_LEN && !id.chars().any(char::is_control)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StopBody {
    port: u16,
}

async fn start(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Result<Response, ApiError> {
    let Some(registry) = available(&ctx) else {
        return Err(ApiError::BadRequest("Tunnel not available".into()));
    };
    let Some(body) = parse_body::<StartBody>(&body) else {
        return Err(ApiError::BadRequest("Invalid request body".into()));
    };
    if body.port < MIN_PORT {
        return Err(ApiError::BadRequest("Port must be 1024 or higher".into()));
    }
    if body.port == ctx.core.port {
        return Err(ApiError::BadRequest(
            "This is Mainframe’s own port, which can’t be tunnelled".into(),
        ));
    }
    if body
        .consumer_id
        .as_deref()
        .is_some_and(|id| !valid_consumer_id(id))
    {
        return Err(ApiError::BadRequest("Invalid consumerId".into()));
    }
    let Some(scheme) = parse_scheme(body.scheme.as_deref()) else {
        return Err(ApiError::BadRequest("Invalid scheme".into()));
    };

    let project_id = ctx.require_chat(&body.chat_id).await?.project_id;

    let scope = PortTunnelScope {
        project_id,
        chat_id: body.chat_id,
    };
    let request = PortTunnelRequest {
        consumer: body.consumer_id,
        scheme,
    };
    let url = registry
        .start_with(body.port, scope, request)
        .await
        .map_err(start_error)?;
    Ok(ok(
        json!({ "url": url, "port": body.port, "scheme": scheme.as_str() }),
    ))
}

/// The status a refused start answers with; its text is the error's own.
fn start_error(error: TunnelStartError) -> ApiError {
    let status = match error {
        TunnelStartError::SchemeMismatch { .. } => StatusCode::CONFLICT,
        TunnelStartError::OriginRejected { .. } => StatusCode::UNPROCESSABLE_ENTITY,
        TunnelStartError::TooManyHolders { .. } => StatusCode::TOO_MANY_REQUESTS,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    ApiError::new(status, error.to_string())
}

async fn stop(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(registry) = available(&ctx) else {
        return fail(StatusCode::BAD_REQUEST, "Tunnel not available");
    };
    let Some(body) = parse_body::<StopBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    registry.stop(body.port).await;
    ok_empty()
}

/// One consumer stops showing the port. The tunnel stops only when it was the
/// last holder; `stopped` says whether it did.
async fn release(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(registry) = available(&ctx) else {
        return fail(StatusCode::BAD_REQUEST, "Tunnel not available");
    };
    let Some(body) = parse_body::<ReleaseBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    if !valid_consumer_id(&body.consumer_id) {
        return fail(StatusCode::BAD_REQUEST, "Invalid consumerId");
    }
    let (released, stopped) = match registry.release(body.port, &body.consumer_id).await {
        PortTunnelRelease::NotHeld => (false, false),
        PortTunnelRelease::Released { stopped } => (true, stopped),
    };
    ok(json!({ "released": released, "stopped": stopped }))
}

/// Re-check a ready tunnel's DNS — the Retry after a timed-out check. The
/// outcome is also broadcast as `tunnel:status`/`dns_verified`.
async fn verify(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(registry) = available(&ctx) else {
        return fail(StatusCode::BAD_REQUEST, "Tunnel not available");
    };
    let Some(body) = parse_body::<StopBody>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    match registry.recheck_dns(body.port).await {
        // `url` names the tunnel the check was about (additive), so a client
        // discards a reply for a tunnel that has since been replaced.
        Some(recheck) => ok(json!({ "dnsVerified": recheck.resolved, "url": recheck.url })),
        None => fail(StatusCode::NOT_FOUND, "No ready tunnel on that port"),
    }
}

async fn list(State(ctx): State<Arc<AppCtx>>) -> Response {
    let Some(registry) = available(&ctx) else {
        return fail(StatusCode::BAD_REQUEST, "Tunnel not available");
    };
    let tunnels: Vec<_> = registry
        .list()
        .into_iter()
        .map(|entry| {
            json!({
                "port": entry.port,
                "url": entry.url,
                "state": if entry.ready { "ready" } else { "starting" },
                "scheme": entry.scheme.as_str(),
                "dnsVerified": entry.dns_verified,
            })
        })
        .collect();
    // `httpsOrigins` tells a client this daemon honours `scheme`: an older one
    // would silently forward an HTTPS dev server over plain HTTP.
    ok(json!({ "tunnels": tunnels, "daemonPort": ctx.core.port, "httpsOrigins": true }))
}

/// The registry plus a real listen port — `start` tunnels `http://localhost:{port}`
/// and every route reports `daemonPort`, both meaningless on the route-unit ctx.
fn available(ctx: &AppCtx) -> Option<&Arc<PortTunnelRegistry>> {
    (ctx.core.port != 0).then_some(&ctx.infra.port_tunnels)
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/tunnel/ports", get(list))
        .route("/api/tunnel/ports/start", post(start))
        .route("/api/tunnel/ports/stop", post(stop))
        .route("/api/tunnel/ports/release", post(release))
        .route("/api/tunnel/ports/verify", post(verify))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::response::IntoResponse;

    #[tokio::test]
    async fn unknown_chat_returns_404_without_starting_tunnel() {
        let mut ctx = AppCtx::test_ctx();
        let inner = Arc::get_mut(&mut ctx).unwrap();
        inner.core.port = 3210;
        inner.infra.port_tunnels = Arc::new(PortTunnelRegistry::new(Arc::new(
            mainframe_launch::TunnelManager::with_config(None, Default::default()),
        )));
        let response = start(
            State(ctx),
            Bytes::from(r#"{"port":8080,"chatId":"missing"}"#),
        )
        .await
        .into_response();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        assert_eq!(
            bytes.as_ref(),
            br#"{"error":"Session not found","success":false}"#
        );
    }
}
