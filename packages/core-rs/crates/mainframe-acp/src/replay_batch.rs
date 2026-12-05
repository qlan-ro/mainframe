//! Compressed replay batches: a `session/resume` replay for a connection that
//! opted in travels as a few `_mainframe.dev/replay_batch` notifications, each
//! carrying up to [`REPLAY_BATCH_MAX_UPDATES`] `session/update` payloads as a
//! zlib-deflated JSON array in base64, instead of one text frame per update.
//!
//! The replay is the only large transfer on the facade (a long chat's is tens
//! of megabytes of JSON, which deflates five to ten times), and the Rust
//! WebSocket stack the daemon uses has no permessage-deflate, so the
//! compression lives in the payload: plain text frames, nothing to negotiate at
//! the transport, and a client decodes with a stock inflater. Live frames are
//! small and stay as they are; a connection that did not opt in gets the
//! per-update replay, one text frame per `session/update`.

use std::io::Write;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use flate2::Compression;
use flate2::write::ZlibEncoder;
use mainframe_types::acp::extensions::{BatchFrame, REPLAY_BATCH_ENCODING, ReplayBatchParams};
use mainframe_types::acp::jsonrpc::JsonRpcNotification;
use mainframe_types::acp::update::SessionUpdate;

use crate::rpc;

/// Updates per batch — bounds the memory one frame holds on either side and
/// lets a client start applying while later batches are still in flight.
pub const REPLAY_BATCH_MAX_UPDATES: usize = 256;

/// The replay `updates`, in order, as `_mainframe.dev/replay_batch`
/// notifications for `session_id`. An empty replay yields no batch at all.
/// A batch that fails to serialize or compress is logged and skipped — the
/// client's `replay_complete` still arrives and its item-count check names
/// the gap.
pub fn replay_batch_notifications(
    session_id: &str,
    updates: &[SessionUpdate],
) -> Vec<JsonRpcNotification> {
    replay_batch_params(session_id, updates)
        .into_iter()
        .map(|params| rpc::notification("_mainframe.dev/replay_batch", params))
        .collect()
}

/// The params of each [`replay_batch_notifications`] batch, for a history
/// response that carries them inline.
pub(crate) fn replay_batch_params(
    session_id: &str,
    updates: &[SessionUpdate],
) -> Vec<ReplayBatchParams> {
    updates
        .chunks(REPLAY_BATCH_MAX_UPDATES)
        .filter_map(|chunk| match encode_batch(chunk) {
            Ok(data) => Some(batch_params(session_id, chunk.len(), data)),
            Err(err) => {
                tracing::warn!(error = %err, session_id, count = chunk.len(), "dropped a replay batch");
                None
            }
        })
        .collect()
}

/// Why one replay batch could not be encoded (it is logged and dropped).
#[derive(Debug, thiserror::Error)]
pub(crate) enum EncodeBatchError {
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Deflate(#[from] std::io::Error),
}

/// The zlib-deflated JSON array of one batch, the bytes both the base64 text
/// form and a binary frame carry.
pub(crate) fn deflate_batch<T: serde::Serialize>(
    updates: &[T],
) -> Result<Vec<u8>, EncodeBatchError> {
    let json = serde_json::to_vec(updates)?;
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(&json)?;
    Ok(encoder.finish()?)
}

/// The payload for one batch: base64 of the zlib-deflated JSON array.
pub(crate) fn encode_batch<T: serde::Serialize>(updates: &[T]) -> Result<String, EncodeBatchError> {
    Ok(STANDARD.encode(deflate_batch(updates)?))
}

/// The replay `updates` as binary-frame batches, cut like
/// [`replay_batch_notifications`]; one that fails to compress is logged and
/// skipped.
pub(crate) fn replay_batch_frames(session_id: &str, updates: &[SessionUpdate]) -> Vec<BatchFrame> {
    updates
        .chunks(REPLAY_BATCH_MAX_UPDATES)
        .filter_map(|chunk| match deflate_batch(chunk) {
            Ok(bytes) => Some(BatchFrame {
                count: chunk.len(),
                bytes,
            }),
            Err(err) => {
                tracing::warn!(error = %err, session_id, count = chunk.len(), "dropped a history frame");
                None
            }
        })
        .collect()
}

pub(crate) fn batch_params(session_id: &str, count: usize, data: String) -> ReplayBatchParams {
    ReplayBatchParams {
        session_id: session_id.to_string(),
        encoding: REPLAY_BATCH_ENCODING.to_string(),
        count,
        data,
    }
}

#[cfg(test)]
#[path = "replay_batch_tests.rs"]
mod tests;
