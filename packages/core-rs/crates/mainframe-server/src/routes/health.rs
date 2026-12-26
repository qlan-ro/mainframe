//! `GET /health`.
//!
//! Bare-JSON response (not the `{success,data}` envelope). Wire contract: the UI
//! reads `version` from the top level of the body
//! (`packages/ui/src/features/daemon/pair-daemon.ts`). Always public (the auth
//! middleware skips it).

use std::sync::Arc;

use axum::extract::State;
use axum::response::Json;
use serde::Serialize;

use crate::ctx::AppCtx;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub status: &'static str,
    pub version: String,
    /// Identifies which process owns the port when diagnosing a stale/orphaned
    /// daemon (version + pid answer "who is serving me" with one curl).
    pub pid: u32,
    pub timestamp: String,
    pub tunnel_url: Option<String>,
    /// Present only on a strict daemon; the personal worker setup requires it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub strict_auth: bool,
}

/// `GET /health`. Mirrors `app.get('/health', ...)` in `src/server/http.ts`.
pub(crate) async fn get_health(State(ctx): State<Arc<AppCtx>>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        version: ctx.core.version.clone(),
        pid: std::process::id(),
        timestamp: mainframe_types::time::now_iso8601(),
        // The tunnel URL is interior-mutable, so this reflects the daemon-tunnel
        // boot start and the tunnel routes' `set_tunnel_url`.
        tunnel_url: ctx.tunnel_url(),
        strict_auth: ctx.core.strict_auth,
    })
}

#[derive(Serialize)]
pub(crate) struct RestartWork {
    pid: u32,
    count: usize,
}

pub(crate) async fn restart_work(
    State(ctx): State<Arc<AppCtx>>,
) -> Result<Json<RestartWork>, axum::http::StatusCode> {
    let unavailable = axum::http::StatusCode::SERVICE_UNAVAILABLE;
    let runs = match &ctx.services.automations {
        Some(engine) => engine.live_run_count().await.map_err(|_| unavailable)?,
        None => return Err(unavailable),
    };
    let manager = ctx.chat.chat_manager.clone();
    let sessions = tokio::task::spawn_blocking(move || manager.restart_work_count())
        .await
        .map_err(|_| unavailable)?
        .map_err(|_| unavailable)?;
    Ok(Json(RestartWork {
        pid: std::process::id(),
        count: runs + sessions,
    }))
}
