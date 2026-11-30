//! Rows compressed as the replay batches are (`replay_batch.rs`): a
//! zlib-deflated JSON array of rows per batch, base64 in text or raw in a
//! binary history frame. A batch closes once it holds
//! [`REPLAY_BATCH_MAX_UPDATES`] items; a row is never split.

use mainframe_types::acp::extensions::{BatchFrame, ReplayBatchParams, TurnRow};

use crate::replay_batch::{REPLAY_BATCH_MAX_UPDATES, batch_params, deflate_batch, encode_batch};

/// `rows` cut into batches of whole rows.
pub(super) fn chunks(rows: &[TurnRow]) -> Vec<&[TurnRow]> {
    let mut out = Vec::new();
    let (mut start, mut items) = (0, 0);
    for (index, row) in rows.iter().enumerate() {
        items += row.items.len().max(1);
        if items >= REPLAY_BATCH_MAX_UPDATES {
            out.push(&rows[start..=index]);
            (start, items) = (index + 1, 0);
        }
    }
    if start < rows.len() {
        out.push(&rows[start..]);
    }
    out
}

/// `rows` as base64 batches; one that fails to encode is logged and skipped.
pub fn row_batches(session_id: &str, rows: &[TurnRow]) -> Vec<ReplayBatchParams> {
    chunks(rows)
        .into_iter()
        .filter_map(|chunk| match encode_batch(chunk) {
            Ok(data) => Some(batch_params(session_id, chunk.len(), data)),
            Err(err) => {
                tracing::warn!(error = %err, session_id, rows = chunk.len(), "dropped a row batch");
                None
            }
        })
        .collect()
}

/// `rows` as binary history frames, cut like [`row_batches`].
pub fn row_frames(session_id: &str, rows: &[TurnRow]) -> Vec<BatchFrame> {
    chunks(rows)
        .into_iter()
        .filter_map(|chunk| match deflate_batch(chunk) {
            Ok(bytes) => Some(BatchFrame {
                count: chunk.len(),
                bytes,
            }),
            Err(err) => {
                tracing::warn!(error = %err, session_id, rows = chunk.len(), "dropped a row frame");
                None
            }
        })
        .collect()
}

/// Rows packed for a history response, each field as the result type names it.
#[derive(Debug, Default)]
pub struct PackedRows {
    pub rows: Option<Vec<TurnRow>>,
    pub row_batches: Option<Vec<ReplayBatchParams>>,
    pub row_frames: Option<bool>,
    pub batch_frames: Option<usize>,
    pub frames: Vec<BatchFrame>,
}

/// Stamp `rows` and pack them as the connection takes history: binary
/// frames, base64 batches, or plain.
pub fn pack(
    session_id: &str,
    mut rows: Vec<TurnRow>,
    row_stamp: &super::RowStamp,
    compressed: bool,
    binary: bool,
) -> PackedRows {
    super::stamp(&mut rows, row_stamp);
    if binary {
        let frames = row_frames(session_id, &rows);
        PackedRows {
            row_frames: Some(true),
            batch_frames: Some(frames.len()),
            frames,
            ..PackedRows::default()
        }
    } else if compressed {
        PackedRows {
            row_batches: Some(row_batches(session_id, &rows)),
            ..PackedRows::default()
        }
    } else {
        PackedRows {
            rows: Some(rows),
            ..PackedRows::default()
        }
    }
}
