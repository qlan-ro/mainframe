//! Voice: the user's key, Live sessions, and transcription. Every route sits
//! behind `voice_gate`, the read-only status included.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::middleware::{from_fn, from_fn_with_state};
use axum::response::Response;
use axum::routing::{delete, get, post, put};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::middleware::private;
use crate::respond::{ok, ok_empty};
use crate::routes::body::parse_json_body;
use crate::voice::gate::voice_gate;
use crate::voice::{
    MAX_RECORDING_BYTES, MAX_RECORDING_MS, Recording, RecordingInput, VoiceError, VoiceKey,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct KeyBody {
    key: String,
}

/// Only the offer: instructions, model and events are the daemon's, and a body
/// that tries to name them is refused.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StartBody {
    sdp: String,
}

/// The parse error is dropped on purpose: it can quote the body, key included.
fn body<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, VoiceError> {
    parse_json_body(bytes).map_err(|_| VoiceError::InvalidRequest)
}

async fn status(State(ctx): State<Arc<AppCtx>>) -> Result<Response, VoiceError> {
    let voice = &ctx.services.voice;
    Ok(ok(json!({
        "hasKey": voice.has_key().await?,
        "activeSessionId": voice.active_session().await,
        "liveLimitMs": voice.live_limit().as_millis() as u64,
        "maxRecordingBytes": MAX_RECORDING_BYTES,
        "maxRecordingMs": MAX_RECORDING_MS,
    })))
}

async fn set_key(State(ctx): State<Arc<AppCtx>>, bytes: Bytes) -> Result<Response, VoiceError> {
    let KeyBody { key } = body(&bytes)?;
    let key = VoiceKey::parse(key).ok_or(VoiceError::InvalidRequest)?;
    ctx.services.voice.set_key(key).await?;
    Ok(ok_empty())
}

async fn clear_key(State(ctx): State<Arc<AppCtx>>) -> Result<Response, VoiceError> {
    ctx.services.voice.clear_key().await?;
    Ok(ok_empty())
}

async fn start_live(State(ctx): State<Arc<AppCtx>>, bytes: Bytes) -> Result<Response, VoiceError> {
    let StartBody { sdp } = body(&bytes)?;
    let answer = ctx.services.voice.start_live(&sdp).await?;
    Ok(ok(json!({
        "sessionId": answer.session_id,
        "sdp": answer.sdp,
        "model": answer.model,
    })))
}

async fn end_live(
    State(ctx): State<Arc<AppCtx>>,
    Path(session_id): Path<String>,
) -> Result<Response, VoiceError> {
    ctx.services.voice.end_live(&session_id).await?;
    Ok(ok_empty())
}

async fn transcribe(State(ctx): State<Arc<AppCtx>>, bytes: Bytes) -> Result<Response, VoiceError> {
    let recording = Recording::from_input(body::<RecordingInput>(&bytes)?)?;
    drop(bytes);
    let text = ctx.services.voice.transcribe(recording).await?;
    Ok(ok(json!({ "text": text })))
}

pub fn router(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/voice/status", get(status))
        .route("/api/voice/key", put(set_key).delete(clear_key))
        .route("/api/voice/live", post(start_live))
        .route("/api/voice/live/{sessionId}", delete(end_live))
        .route("/api/voice/transcriptions", post(transcribe))
        .route_layer(from_fn_with_state(Arc::clone(ctx), voice_gate))
        .route_layer(from_fn(private))
}
