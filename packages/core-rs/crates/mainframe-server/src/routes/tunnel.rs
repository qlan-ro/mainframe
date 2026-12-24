//! The cloudflared tunnel routes.
//!
//! Four endpoints under `/api/tunnel`: `status`, `config`, `start`, `stop`. `start`
//! and `stop` drive `ctx.infra.tunnel_manager`, update the `/health` tunnel URL via
//! `set_tunnel_url`, and persist the tunnel config through a [`TunnelConfigStore`].
//!
//! Running and saved are separate outcomes: a tunnel can start while saving its
//! config fails. `start` and `stop` report `saved` (and `saveError`) beside the
//! result instead of hiding a failed write, and a `clearConfig` stop whose
//! clear fails answers with an error, so the client keeps showing the config.
//! A stop writes its disabled flag and cleared credentials atomically.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use axum::Json;
use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_runtime::config::{ConfigError, PartialMainframeConfig};
use serde_json::{Map, Value, json};

use crate::ctx::AppCtx;
use crate::input_error::InputError;
use crate::respond::fail_with;
use crate::respond::{fail, ok};

mod store;
use store::{RuntimeConfigStore, TunnelConfigStore};

#[cfg(test)]
#[path = "tunnel_tests.rs"]
mod tests;

async fn get_status(State(ctx): State<Arc<AppCtx>>) -> Response {
    let _boot = ctx.infra.tunnel_boot.read().await;
    let url = ctx.infra.tunnel_manager.get_url("daemon");
    let verified = url.is_some() && ctx.infra.tunnel_manager.verify("daemon").await;
    ok(json!({ "running": url.is_some(), "url": url, "verified": verified }))
}

async fn get_config_route() -> Response {
    get_config_with(&RuntimeConfigStore).await
}

async fn get_config_with(store: &impl TunnelConfigStore) -> Response {
    let Some(stored) = load_saved(store).await else {
        return ok(json!({ "hasToken": false, "url": Value::Null }));
    };
    ok(json!({
        "hasToken": stored.token.is_some(),
        "url": stored.url,
    }))
}

async fn start(State(ctx): State<Arc<AppCtx>>, body: Option<Json<Value>>) -> Response {
    let _boot = ctx.infra.tunnel_boot.read().await;
    start_with(&ctx, body.map(|Json(v)| v), &RuntimeConfigStore).await
}

async fn stop(State(ctx): State<Arc<AppCtx>>, body: Option<Json<Value>>) -> Response {
    let _boot = ctx.infra.tunnel_boot.read().await;
    stop_with(&ctx, body.map(|Json(v)| v), &RuntimeConfigStore).await
}

async fn start_with(ctx: &AppCtx, body: Option<Value>, store: &impl TunnelConfigStore) -> Response {
    let manager = &ctx.infra.tunnel_manager;
    if ctx.core.port == 0 {
        return fail(StatusCode::BAD_REQUEST, "Tunnel not available");
    };

    let body = body.unwrap_or_else(|| json!({}));
    let (body_token, body_url) = match parse_start_body(&body) {
        Ok(pair) => pair,
        Err(error) => return fail_with(&error),
    };

    // Fall back to the persisted config when the renderer omits a token — this
    // happens when the user clicks "Start" on an already-configured named tunnel.
    let cfg = load_saved(store).await;
    let token = body_token
        .clone()
        .or_else(|| cfg.as_ref().and_then(|c| c.token.clone()));
    let named_url = body_url
        .clone()
        .or_else(|| cfg.as_ref().and_then(|c| c.url.clone()));

    if let Some(existing) = manager.get_url("daemon")
        && body_token.is_none()
    {
        return ok(json!({ "url": existing }));
    }

    match manager
        .start(ctx.core.port, "daemon", named_options(token, named_url))
        .await
    {
        Ok(url) => {
            ctx.infra.tunnel_decided.store(true, Ordering::Relaxed);
            ctx.set_tunnel_url(Some(url.clone()));
            // Only persist new credentials when the caller explicitly provided them.
            let (tunnel_token, tunnel_url) = match (body_token, body_url) {
                (Some(token), Some(url)) => (Some(token), Some(url)),
                _ => (None, None),
            };
            let partial = PartialMainframeConfig {
                tunnel: Some(true),
                tunnel_token,
                tunnel_url,
                ..PartialMainframeConfig::default()
            };
            let mut data = Map::new();
            data.insert("url".to_string(), json!(url));
            report_save(&mut data, store.save(partial).await);
            ok(Value::Object(data))
        }
        Err(error) => fail(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    }
}

async fn stop_with(ctx: &AppCtx, body: Option<Value>, store: &impl TunnelConfigStore) -> Response {
    let manager = &ctx.infra.tunnel_manager;
    let body = body.unwrap_or_else(|| json!({}));
    let clear_config = match parse_stop_body(&body) {
        Ok(clear) => clear,
        Err(error) => return fail_with(&error),
    };

    ctx.infra.tunnel_decided.store(true, Ordering::Relaxed);
    manager.stop("daemon").await;
    ctx.set_tunnel_url(None);

    // The disabled flag and the cleared credentials are one write: a failure
    // leaves both as they were, so what Settings shows after an error is what
    // a restart brings back.
    let saved = store.disable(clear_config).await;
    if clear_config && let Err(error) = saved {
        tracing::warn!(%error, "disabling and clearing the tunnel config failed");
        return fail(
            StatusCode::INTERNAL_SERVER_ERROR,
            clear_failure(load_saved(store).await.map(|config| config.enabled), &error),
        );
    }
    let mut data = Map::new();
    report_save(&mut data, saved);
    ok(Value::Object(data))
}

async fn load_saved(store: &impl TunnelConfigStore) -> Option<store::StoredTunnel> {
    match store.load().await {
        Ok(config) => Some(config),
        Err(err) => {
            tracing::warn!(error = %err, "Tunnel config read failed");
            None
        }
    }
}

/// Why a clear failed: the saved config was kept, and what the kept enabled
/// flag (`None` when it cannot be read) brings back when the daemon starts.
fn clear_failure(kept_enabled: Option<bool>, error: &ConfigError) -> String {
    let restart = match kept_enabled {
        Some(true) => ", so the tunnel will start again with the daemon",
        Some(false) => "; the tunnel stays off when the daemon starts",
        None => "",
    };
    format!(
        "The tunnel stopped, but its saved configuration could not be cleared and was kept{restart}: {error}"
    )
}

/// Record whether the config write succeeded: `saved`, plus `saveError` when
/// it did not. Additive fields; a client that ignores them sees the old reply.
fn report_save(data: &mut Map<String, Value>, saved: Result<(), ConfigError>) {
    data.insert("saved".to_string(), json!(saved.is_ok()));
    if let Err(error) = saved {
        tracing::warn!(%error, "saving the tunnel config failed");
        data.insert("saveError".to_string(), json!(error.to_string()));
    }
}

/// A named tunnel's options, or `None` (a quick tunnel) without a token.
fn named_options(
    token: Option<String>,
    url: Option<String>,
) -> Option<mainframe_launch::TunnelStartOptions> {
    token.map(|token| mainframe_launch::TunnelStartOptions {
        token: Some(token),
        url,
        ..mainframe_launch::TunnelStartOptions::default()
    })
}

/// Start body: an optional non-empty `token` and an optional URL `url`.
fn parse_start_body(body: &Value) -> Result<(Option<String>, Option<String>), InputError> {
    let token = match body.get("token") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
        _ => return Err(InputError::Rejected("Invalid token")),
    };
    let url = match body.get("url") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if is_url(s) => Some(s.clone()),
        _ => return Err(InputError::Rejected("Invalid url")),
    };
    Ok((token, url))
}

/// Stop body: an optional boolean `clearConfig`.
fn parse_stop_body(body: &Value) -> Result<bool, InputError> {
    match body.get("clearConfig") {
        None | Some(Value::Null) => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        _ => Err(InputError::Rejected("Invalid clearConfig")),
    }
}

/// Minimal URL check: a scheme + `://` + non-empty authority.
fn is_url(s: &str) -> bool {
    match s.split_once("://") {
        Some((scheme, rest)) => !scheme.is_empty() && !rest.is_empty(),
        None => false,
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/tunnel/status", get(get_status))
        .route("/api/tunnel/config", get(get_config_route))
        .route("/api/tunnel/start", post(start))
        .route("/api/tunnel/stop", post(stop))
}
