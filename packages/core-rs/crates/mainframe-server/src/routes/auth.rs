//! Mobile pairing and device management.
use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

use axum::Extension;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, Query, State};
use axum::http::HeaderMap;
use axum::http::StatusCode;
use axum::http::header::AUTHORIZATION;
use axum::response::Response;
use axum::routing::{delete, get, post};
use mainframe_runtime::auth::local_pairing::{LOCAL_PAIRING_HEADER, verify_local_pairing_key};
use mainframe_runtime::auth::local_voice::verify_local_voice_token;
use mainframe_runtime::auth::{TokenPayload, generate_pairing_code, sign_payload};
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::middleware::auth::{auth_unavailable, validate_device_token};
use crate::net::trust_proxy_client_ip;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::parse_body;

const PAIRING_EXPIRY_MS: i64 = 5 * 60 * 1000;
const MAX_PAIRING_ATTEMPTS: u32 = 5;
const RATE_LIMIT_WINDOW_MS: i64 = 60 * 1000;
const RATE_LIMIT_MAX_FAILURES: u32 = 10;
const RECENT_PAIRING_TTL_MS: i64 = 60 * 1000;

#[derive(Clone)]
struct PendingPairing {
    generation: u64,
    device_name: String,
    /// The owner's app, `mainframe pair` or a trusted device asked for the code.
    proven: bool,
    created_at: i64,
    failed_attempts: u32,
}

struct RateLimitEntry {
    failures: u32,
    window_start: i64,
}

struct RecentPairing {
    device_id: String,
    device_name: String,
    consumed_at: i64,
}

#[derive(Default)]
struct AuthState {
    generation: u64,
    pending: HashMap<String, PendingPairing>,
    rate: HashMap<String, RateLimitEntry>,
    recent: HashMap<String, RecentPairing>,
}

type Pairings = Arc<Mutex<AuthState>>;

use mainframe_types::time::now_ms;

fn clean_recent_pairings(state: &mut AuthState) {
    let now = now_ms();
    state
        .recent
        .retain(|_, entry| now - entry.consumed_at <= RECENT_PAIRING_TTL_MS);
}

fn clean_expired_pairings(state: &mut AuthState) {
    let now = now_ms();
    state
        .pending
        .retain(|_, pairing| now - pairing.created_at <= PAIRING_EXPIRY_MS);
    state
        .rate
        .retain(|_, entry| now - entry.window_start <= RATE_LIMIT_WINDOW_MS);
    clean_recent_pairings(state);
}

fn is_rate_limited(state: &mut AuthState, ip: &str) -> bool {
    let Some(entry) = state.rate.get(ip) else {
        return false;
    };
    if now_ms() - entry.window_start > RATE_LIMIT_WINDOW_MS {
        state.rate.remove(ip);
        return false;
    }
    entry.failures >= RATE_LIMIT_MAX_FAILURES
}

fn record_failure(state: &mut AuthState, ip: &str) {
    let now = now_ms();
    match state.rate.get_mut(ip) {
        Some(entry) if now - entry.window_start <= RATE_LIMIT_WINDOW_MS => entry.failures += 1,
        _ => {
            state.rate.insert(
                ip.to_string(),
                RateLimitEntry {
                    failures: 1,
                    window_start: now,
                },
            );
        }
    }
}

#[derive(Deserialize)]
struct ConfirmBody {
    #[serde(rename = "pairingCode")]
    pairing_code: String,
    #[serde(rename = "deviceName")]
    device_name: Option<String>,
    #[serde(rename = "clientDeviceId")]
    client_device_id: String,
}

fn is_valid_uuid(s: &str) -> bool {
    // /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    let bytes = s.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    let groups = [8usize, 4, 4, 4, 12];
    let mut idx = 0;
    for (g, &len) in groups.iter().enumerate() {
        if g > 0 {
            if bytes[idx] != b'-' {
                return false;
            }
            idx += 1;
        }
        for i in 0..len {
            let c = bytes[idx + i];
            let hex = c.is_ascii_digit() || (b'a'..=b'f').contains(&c.to_ascii_lowercase());
            if !hex {
                return false;
            }
        }
        // Version nibble (group index 2) must be 1-5; variant nibble (group 3) 8/9/a/b.
        if g == 2 {
            let v = bytes[idx].to_ascii_lowercase();
            if !(b'1'..=b'5').contains(&v) {
                return false;
            }
        }
        if g == 3 {
            let v = bytes[idx].to_ascii_lowercase();
            if !matches!(v, b'8' | b'9' | b'a' | b'b') {
                return false;
            }
        }
        idx += len;
    }
    idx == bytes.len()
}

fn is_valid_pair_code(s: &str) -> bool {
    // /^[A-Z0-9]{6}$/
    s.len() == 6
        && s.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    headers
        .get(AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .map(str::to_string)
}

fn client_ip_from(peer: &SocketAddr, headers: &HeaderMap) -> String {
    let forwarded = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok());
    // The confirm rate-limit key resolves the client IP with trust-proxy=loopback,
    // the same proxy-addr rule as the auth middleware (not the WS first-hop rule).
    trust_proxy_client_ip(&peer.ip().to_string(), forwarded)
}

/// Whether the request shows more than that it came from this computer.
fn is_proven(secret: &str, device: Option<&TokenPayload>, headers: &HeaderMap) -> bool {
    let header = |name| headers.get(name).and_then(|value| value.to_str().ok());
    device.is_some_and(|device| !device.unproven)
        || header(LOCAL_PAIRING_HEADER).is_some_and(|key| verify_local_pairing_key(secret, key))
        || bearer_token(headers).is_some_and(|token| verify_local_voice_token(secret, &token))
}

async fn pair(
    State(ctx): State<Arc<AppCtx>>,
    Extension(auth): Extension<Pairings>,
    device: Option<Extension<TokenPayload>>,
    headers: HeaderMap,
) -> Response {
    let Some(secret) = &ctx.core.auth_secret else {
        return fail(StatusCode::BAD_REQUEST, "Auth not configured");
    };
    let proven = is_proven(secret, device.as_deref(), &headers);
    let mut state = auth.lock_recover();
    clean_expired_pairings(&mut state);
    let mut code = generate_pairing_code();
    while state.pending.contains_key(&code) || state.recent.contains_key(&code) {
        code = generate_pairing_code();
    }
    state.pending.clear();
    state.generation = state.generation.wrapping_add(1);
    let generation = state.generation;
    state.pending.insert(
        code.clone(),
        PendingPairing {
            generation,
            device_name: "Unknown Device".to_string(),
            proven,
            created_at: now_ms(),
            failed_attempts: 0,
        },
    );
    ctx.infra.pairing_tunnel.renew();
    ok(json!({ "pairingCode": code }))
}

async fn status(State(ctx): State<Arc<AppCtx>>, headers: HeaderMap) -> Response {
    let Some(secret) = ctx.core.auth_secret.clone() else {
        return ok(json!({ "valid": true, "authEnabled": false }));
    };
    let Some(token) = bearer_token(&headers) else {
        return ok(json!({ "valid": false }));
    };
    match validate_device_token(&ctx.core.db, secret, token).await {
        Ok(Some(payload)) => ok(json!({ "valid": true, "deviceId": payload.device_id })),
        Ok(None) => ok(json!({ "valid": false })),
        Err(err) => auth_unavailable(&err),
    }
}

async fn pair_status(
    Query(params): Query<HashMap<String, String>>,
    Extension(auth): Extension<Pairings>,
) -> Response {
    let Some(code) = params.get("code") else {
        return fail(StatusCode::BAD_REQUEST, "Invalid code");
    };
    if !is_valid_pair_code(code) {
        return fail(StatusCode::BAD_REQUEST, "Invalid code");
    }
    let mut state = auth.lock_recover();
    clean_recent_pairings(&mut state);
    match state.recent.get(code) {
        None => ok(json!({ "paired": false })),
        Some(entry) => ok(json!({
            "paired": true,
            "deviceId": entry.device_id,
            "deviceName": entry.device_name,
        })),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/auth/pair", post(pair))
        .route("/api/auth/confirm", post(confirm))
        .route("/api/auth/status", get(status))
        .route(
            "/api/auth/register-push",
            post(register_push).delete(unregister_push),
        )
        .route("/api/auth/devices", get(list_devices))
        .route("/api/auth/devices/{deviceId}", delete(delete_device))
        .route("/api/auth/pair-status", get(pair_status))
        .layer(Extension(Pairings::default()))
}

mod confirm;
mod devices;
use confirm::confirm;
use devices::{delete_device, list_devices, register_push, unregister_push};
