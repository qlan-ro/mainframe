//! Rows compressed as the replay batches are (`replay_batch.rs`): a
//! zlib-deflated JSON array of rows per batch, base64 in text or raw in a
//! binary history frame.
//!
//! A chunk (one batch, or one snapshot message) holds at most
//! [`REPLAY_BATCH_MAX_UPDATES`] items and about [`ROW_CHUNK_MAX_BYTES`] of
//! item JSON. A row that would go over is split between items: the next
//! chunk opens with the rest of it, marked `continued`, which a client
//! appends to the row before it. Only the first piece carries
//! `itemsBefore` and only the last `itemsAfter`. An item larger than the
//! byte budget travels alone; items are never split.

use mainframe_types::acp::extensions::{BatchFrame, ReplayBatchParams, TurnRow};

use crate::replay_batch::{REPLAY_BATCH_MAX_UPDATES, batch_params, deflate_batch, encode_batch};
use crate::turn_window::encoded_bytes;

/// About 1 MB of item JSON per chunk, before compression.
pub const ROW_CHUNK_MAX_BYTES: usize = 1_000_000;

/// `rows` cut into chunks within both budgets, splitting a row when needed.
pub(super) fn chunks(rows: Vec<TurnRow>) -> Vec<Vec<TurnRow>> {
    let mut chunker = Chunker {
        max_items: REPLAY_BATCH_MAX_UPDATES,
        max_bytes: ROW_CHUNK_MAX_BYTES,
        ..Chunker::default()
    };
    for row in rows {
        chunker.push_row(row);
    }
    chunker.close();
    chunker.out
}

#[derive(Default)]
struct Chunker {
    max_items: usize,
    max_bytes: usize,
    out: Vec<Vec<TurnRow>>,
    chunk: Vec<TurnRow>,
    items: usize,
    bytes: usize,
}

impl Chunker {
    /// Whether adding `bytes` more (one item) goes over a budget; an empty
    /// chunk always takes it.
    fn full_for(&self, bytes: usize) -> bool {
        self.items > 0 && (self.items >= self.max_items || self.bytes + bytes > self.max_bytes)
    }

    fn take(&mut self, bytes: usize) {
        self.items += 1;
        self.bytes += bytes;
    }

    fn close(&mut self) {
        if !self.chunk.is_empty() {
            self.out.push(std::mem::take(&mut self.chunk));
        }
        (self.items, self.bytes) = (0, 0);
    }

    fn push_row(&mut self, mut piece: TurnRow) {
        let items = std::mem::take(&mut piece.items);
        let items_after = piece.items_after.take();
        if items.is_empty() {
            // An empty row still counts as one item.
            let bytes = encoded_bytes(&piece);
            if self.full_for(bytes) {
                self.close();
            }
            self.take(bytes);
            piece.items_after = items_after;
            self.chunk.push(piece);
            return;
        }
        for item in items {
            let bytes = encoded_bytes(&item);
            if self.full_for(bytes) {
                if !piece.items.is_empty() {
                    let rest = continuation(&piece);
                    self.chunk.push(std::mem::replace(&mut piece, rest));
                }
                self.close();
            }
            self.take(bytes);
            piece.items.push(item);
        }
        piece.items_after = items_after;
        self.chunk.push(piece);
    }
}

/// The next piece of `piece`'s row: same turn, origin and state, no items.
fn continuation(piece: &TurnRow) -> TurnRow {
    TurnRow {
        turn_id: piece.turn_id.clone(),
        origin: piece.origin,
        items: Vec::new(),
        items_before: None,
        items_after: None,
        continued: true,
        state: piece.state.clone(),
        facts: None,
    }
}

/// One chunk as a base64 batch, or `None` (logged) when it fails to encode.
pub(super) fn chunk_batch(session_id: &str, chunk: &[TurnRow]) -> Option<ReplayBatchParams> {
    match encode_batch(chunk) {
        Ok(data) => Some(batch_params(session_id, chunk.len(), data)),
        Err(err) => {
            tracing::warn!(error = %err, session_id, rows = chunk.len(), "dropped a row batch");
            None
        }
    }
}

/// `rows` as base64 batches; one that fails to encode is logged and skipped.
pub fn row_batches(session_id: &str, rows: Vec<TurnRow>) -> Vec<ReplayBatchParams> {
    chunks(rows)
        .iter()
        .filter_map(|chunk| chunk_batch(session_id, chunk))
        .collect()
}

/// `rows` as binary history frames, cut like [`row_batches`].
pub fn row_frames(session_id: &str, rows: Vec<TurnRow>) -> Vec<BatchFrame> {
    chunks(rows)
        .into_iter()
        .filter_map(|chunk| match deflate_batch(&chunk) {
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
        let frames = row_frames(session_id, rows);
        PackedRows {
            row_frames: Some(true),
            batch_frames: Some(frames.len()),
            frames,
            ..PackedRows::default()
        }
    } else if compressed {
        PackedRows {
            row_batches: Some(row_batches(session_id, rows)),
            ..PackedRows::default()
        }
    } else {
        PackedRows {
            rows: Some(rows),
            ..PackedRows::default()
        }
    }
}
