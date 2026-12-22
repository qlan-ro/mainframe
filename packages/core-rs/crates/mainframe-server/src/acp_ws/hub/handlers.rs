//! The `ChatSurface` sink: `on_chat_surface_event`'s dispatch match and one
//! handler method per event family. Every method routes through `fanout.rs`,
//! which owns the delivery critical section (per-session FIFO order and the
//! resume buffer) — nothing here takes a lock itself.

use std::sync::{Arc, OnceLock};

use mainframe_acp::encoder::delta::EncodedDelta;
use mainframe_acp::encoder::{self, EncodedItem};
use mainframe_acp::{OptInNotification, gate_request_id, rpc};
use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent, TurnStopReason};
use mainframe_display::DisplayDelta;
use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, RetryMarker, UsageMeta};
use mainframe_types::acp::update::{StopReason, UsageUpdate};
use mainframe_types::adapter::{ContextUsage, ControlRequest};
use mainframe_types::display::StreamingLeafKind;
use tracing::debug;

use super::super::facade_conn::{LazyFullEncoding, StreamOp};
use super::FacadeHub;

fn stop_reason(reason: TurnStopReason) -> Option<StopReason> {
    match reason {
        TurnStopReason::Completed => Some(StopReason::EndTurn),
        TurnStopReason::Cancelled => Some(StopReason::Cancelled),
        TurnStopReason::Error => Some(StopReason::Error),
        TurnStopReason::Unknown => None,
    }
}

fn usage_update(usage: &ContextUsage) -> UsageUpdate {
    let meta = serde_json::json!({
        MAINFRAME_META_NAMESPACE: UsageMeta { percentage: usage.percentage }
    });
    UsageUpdate {
        used: usage.total_tokens.max(0) as u64,
        size: usage.max_tokens.max(0) as u64,
        cost: None,
        meta: Some(meta),
    }
}

impl FacadeHub {
    pub(super) fn handle_turn_started(&self, chat_id: &str, started_at_ms: Option<i64>) {
        self.background.turn_started(chat_id);
        self.foreground_started(chat_id, started_at_ms);
        self.rows_turn_started(chat_id);
    }

    pub(super) fn handle_turn_finished(&self, chat_id: &str, reason: TurnStopReason) {
        self.finish_compaction(chat_id, reason);
        self.end_foreground(chat_id);
        self.apply_stream_op(chat_id, StreamOp::TurnFinished(stop_reason(reason)));
        self.rows_turn_finished(chat_id, stop_reason(reason));
        self.schedule_history_refresh(chat_id);
        // No receiver is the common case: nothing is closing.
        /* expected */
        let _ = self.turn_finished.send(chat_id.to_string());
    }

    /// Encode only when someone is listening OR the chat has a revision log
    /// to record into (accounting must not depend on connection presence) — a
    /// chat with neither pays nothing new.
    ///
    /// Encodes only `delta.changes` (`encode_container`, not
    /// `encode_revision`'s whole-snapshot `encode_messages`), plus any other
    /// container whose turn stamp moved (`live_turns.rs`), with the
    /// `streaming` flag landing on ordinal `len - 1` — the chat side's own
    /// "last non-queued container" rule, which already guarantees that ordinal
    /// is always in `changes` whenever `streaming` is `Some`. `full` is a
    /// lazily evaluated, `Arc`-memoized per-container encoding of the delta's
    /// WHOLE snapshot — forced here outright when `delta.full` (its `changes`
    /// would otherwise need to cover every ordinal to become an
    /// `EncodedDelta`'s own `full` shape), and left lazy otherwise, for
    /// whichever of `record_delta` or an unseeded attached stream's
    /// `on_revision_delta` needs the fresh-attach fallback — computed at most
    /// once no matter how many of those call it inside this one synchronous
    /// call.
    pub(super) fn handle_display_revision(
        &self,
        chat_id: &str,
        delta: &DisplayDelta,
        streaming: Option<StreamingLeafKind>,
    ) {
        self.live_turns.note_revision(chat_id);
        // Kept even when nothing is encoded: a run that ends reads its turn
        // from it.
        self.row_states.watch_display(chat_id, &delta.snapshot);
        let connections = self.attached_connections(chat_id);
        if connections.is_empty() && !self.has_revision_log(chat_id) {
            self.live_turns.forget(chat_id);
            self.rows_untracked(chat_id);
            return;
        }
        let full = lazy_full_encoding(delta, streaming);
        let encoded = if delta.full {
            let containers = full();
            self.live_turns.seed(chat_id, delta, &containers);
            EncodedDelta::full(containers)
        } else {
            EncodedDelta {
                full: false,
                changes: self.live_turns.encode(chat_id, delta, streaming, || full()),
                len: delta.len,
            }
        };
        let cursor = self.record_display_delta(chat_id, &encoded, || full());
        if !connections.is_empty() {
            self.on_display_revision(chat_id, Arc::new(encoded), full, cursor);
        }
        // Behind the revision's own frames, and with no listener too while
        // the log records: a turn that ends then binds its end to the right
        // turn.
        self.rows_revised(chat_id, delta);
    }

    /// A gate of `background` work leaves the turn running: only the child
    /// that asks reports the wait.
    pub(super) fn handle_gate_raised(
        &self,
        chat_id: &str,
        request: ControlRequest,
        background: bool,
    ) {
        self.propose_plan(chat_id, &request);
        self.rows_gate_raised(chat_id, &request.request_id, || {
            self.raise_gate(chat_id, &request);
        });
        if !background {
            self.block_foreground(chat_id);
        }
    }

    /// A connection still holding the gate did not answer it (the answer path
    /// removes its own entry first), so it is withdrawn there with the
    /// standard `$/cancel_request`, and any later answer is dropped.
    pub(super) fn handle_gate_resolved(&self, chat_id: &str, request_id: &str) {
        self.locked_registry().mark_resolved(chat_id, request_id);
        self.rows_gate_resolved(chat_id, request_id);
        let rpc_id = super::rpc_id_string(request_id);
        self.apply_stream_op(chat_id, StreamOp::GateSettled(rpc_id.clone()));
        let withdrawal = rpc::cancel_request_notification(&gate_request_id(request_id));
        for entry in self.connections.iter() {
            let connection = entry.value();
            if connection.remove_gate(&rpc_id).is_some() {
                connection.send_json(&withdrawal);
                debug!(chat_id, request_id, "pending gate withdrawn");
            }
        }
        self.withdraw_proposal(chat_id, request_id);
    }

    /// The status notification rides the session FIFO ahead of the marker: the
    /// marker only travels on the next content upsert, which never comes while
    /// a reconnect is pending. It is transient, never replayed.
    pub(super) fn handle_retry(&self, chat_id: &str, attempt: i64, reason: Option<String>) {
        let note = mainframe_acp::retry_status_notification(chat_id, attempt, reason.as_deref());
        self.push_notification(chat_id, &note, OptInNotification::RetryStatus);
        self.apply_stream_op(chat_id, StreamOp::Retry(RetryMarker { attempt, reason }));
    }

    pub(super) fn handle_queue_changed(
        &self,
        chat_id: &str,
        refs: Vec<mainframe_types::chat::QueuedMessageRef>,
    ) {
        let note = mainframe_acp::queue_state_notification(chat_id, refs);
        self.push_notification(chat_id, &note, OptInNotification::QueueState);
    }

    /// Rotates the chat's revision-log epoch: the daemon wiped
    /// the transcript, so every cursor issued against the old one would be
    /// reinterpreting a stale revision against reconstructed state —
    /// `RevisionLog`'s module doc calls that out as the thing epochs exist
    /// to prevent.
    pub(super) fn handle_transcript_cleared(&self, chat_id: &str) {
        self.reset_revision_epoch(chat_id);
        self.rows_cleared(chat_id);
        let note = mainframe_acp::transcript_cleared_notification(chat_id);
        self.push_notification(chat_id, &note, OptInNotification::TranscriptCleared);
    }

    /// Same FIFO as content updates: a resync must not overtake the frames
    /// whose loss triggered the eviction. Rotates the revision epoch too — the
    /// daemon's view just diverged from what an attached client holds, the same
    /// condition that invalidates an old cursor.
    pub(super) fn handle_resync(&self, chat_id: &str) {
        self.reset_revision_epoch(chat_id);
        let note = mainframe_acp::resync_notification(chat_id);
        self.push_notification(chat_id, &note, OptInNotification::Resync);
    }

    pub(super) fn handle_usage(&self, chat_id: &str, usage: &ContextUsage) {
        self.apply_stream_op(chat_id, StreamOp::Usage(usage_update(usage)));
    }

    /// Chat teardown: nothing else ever clears the gate registry's per-chat
    /// bookkeeping, a connection's per-chat session state, or the chat's
    /// revision log.
    pub(super) fn handle_chat_ended(&self, chat_id: &str) {
        self.compacting.remove(chat_id);
        self.end_foreground(chat_id);
        self.locked_registry().forget_chat(chat_id);
        self.forget_proposals(chat_id);
        for entry in self.connections.iter() {
            entry.value().forget_chat(chat_id);
        }
        self.drop_revision_log(chat_id);
        self.background.forget(chat_id);
        self.forget_history_refresh(chat_id);
        self.live_turns.end(chat_id);
        self.rows_forget(chat_id);
    }
}

/// Dispatch only: every arm delegates to one of the handlers above.
impl ChatSurface for FacadeHub {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        use ChatSurfaceEvent as Event;
        match event {
            Event::TurnAccepted { .. } => {}
            Event::TurnStarted {
                chat_id,
                started_at_ms,
            } => self.handle_turn_started(&chat_id, started_at_ms),
            Event::TurnFinished {
                chat_id,
                stop_reason: reason,
            } => self.handle_turn_finished(&chat_id, reason),
            Event::DisplayRevision {
                chat_id,
                delta,
                streaming,
            } => self.handle_display_revision(&chat_id, &delta, streaming),
            Event::GateRaised {
                chat_id,
                request,
                background,
            } => self.handle_gate_raised(&chat_id, request, background),
            Event::GateResolved {
                chat_id,
                request_id,
            } => self.handle_gate_resolved(&chat_id, &request_id),
            Event::ForegroundResumed { chat_id } => self.resume_foreground(&chat_id),
            Event::Retry {
                chat_id,
                attempt,
                reason,
            } => self.handle_retry(&chat_id, attempt, reason),
            Event::QueueChanged { chat_id, refs } => self.handle_queue_changed(&chat_id, refs),
            Event::TranscriptCleared { chat_id } => self.handle_transcript_cleared(&chat_id),
            Event::Resync { chat_id } => self.handle_resync(&chat_id),
            Event::Compaction { chat_id, phase } => self.handle_compaction(&chat_id, phase),
            Event::Notice { chat_id, notice } => self.handle_notice(&chat_id, notice),
            Event::Usage { chat_id, usage } => self.handle_usage(&chat_id, &usage),
            Event::ChatEnded { chat_id } => self.handle_chat_ended(&chat_id),
            Event::TitleChanged { chat_id, title } => self.handle_title_changed(&chat_id, title),
            Event::DisplayReleased { chat_id } => self.handle_display_released(&chat_id),
            Event::TodosChanged { chat_id, todos } => self.handle_todos_changed(&chat_id, &todos),
            Event::CommandsChanged { chat_id } => self.handle_commands_changed(chat_id),
            Event::AdapterChanged {
                chat_id,
                adapter_id,
            } => self.handle_adapter_changed(&chat_id, &adapter_id),
        }
    }
}

/// A per-container encoding of `delta`'s WHOLE materialized snapshot, computed
/// at most once no matter how many of this call's consumers force it —
/// `record_display_delta` and every attached connection's `on_revision_delta`
/// share the same `Arc`-memoized closure. Correct to call even outside the
/// synchronous window that produced `delta`, UNLIKE
/// `delta.snapshot.materialize()` directly, because the `OnceLock` freezes
/// whatever the first call observed — but nothing here ever calls it outside
/// that window regardless (see `StreamOp::Revision`'s doc).
fn lazy_full_encoding(
    delta: &DisplayDelta,
    streaming: Option<StreamingLeafKind>,
) -> LazyFullEncoding {
    let snapshot = delta.snapshot.clone();
    let cell: Arc<OnceLock<Vec<Vec<EncodedItem>>>> = Arc::new(OnceLock::new());
    Arc::new(move || {
        cell.get_or_init(|| {
            let messages = snapshot.materialize();
            encoder::encode_containers(&messages, streaming)
        })
        .clone()
    })
}
