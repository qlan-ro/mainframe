//! The hub's turn-row side (#467): the state stamps `row_states.rs` keeps,
//! turned into `_mainframe.dev/turn_update` frames for the connections that
//! opted into turn rows, and the stamp a snapshot or page carries.

use mainframe_acp::turn_rows::{RowStamp, turn_update_notification};
use mainframe_display::DisplayDelta;
use mainframe_types::acp::extensions::TurnEnd;
use mainframe_types::acp::update::StopReason;

use super::super::facade_conn::StreamOp;
use super::FacadeHub;
use super::row_states::{ChatRows, SnapshotRows, TurnUpdates};

fn turn_end(reason: Option<StopReason>) -> TurnEnd {
    match reason {
        Some(StopReason::Cancelled) => TurnEnd::Stopped,
        Some(StopReason::Error | StopReason::Refusal) => TurnEnd::Error,
        _ => TurnEnd::Finished,
    }
}

impl FacadeHub {
    /// Each update through the session FIFO; `deliver_op` drops it for a
    /// connection that did not opt in.
    fn push_turn_updates(&self, chat_id: &str, updates: TurnUpdates) {
        for (turn_id, state) in updates {
            let note = turn_update_notification(chat_id, &turn_id, state);
            match serde_json::to_string(&note) {
                Ok(payload) => self.apply_stream_op(chat_id, StreamOp::TurnRow(payload)),
                Err(err) => {
                    tracing::warn!(error = %err, chat_id, "failed to serialize a turn update")
                }
            }
        }
    }

    /// Change the chat's row state and send what it changes, in one
    /// critical section (`RowStates::change`).
    fn change_rows(&self, chat_id: &str, change: impl FnOnce(&mut ChatRows)) {
        self.row_states.change(chat_id, change, |updates| {
            self.push_turn_updates(chat_id, updates);
        });
    }

    pub(super) fn rows_turn_started(&self, chat_id: &str) {
        self.change_rows(chat_id, ChatRows::turn_started);
    }

    /// The end belongs to the turn the chat's display shows last now: the
    /// one the run ran in.
    pub(super) fn rows_turn_finished(&self, chat_id: &str, reason: Option<StopReason>) {
        let turn = self.row_states.displayed_last_turn(chat_id);
        self.change_rows(chat_id, |rows| rows.turn_finished(turn, turn_end(reason)));
    }

    /// Record the gate, then `expose` the request, then send the state: a
    /// client cannot answer (and resolve) a gate the hub has not recorded.
    pub(super) fn rows_gate_raised(&self, chat_id: &str, request_id: &str, expose: impl FnOnce()) {
        self.row_states.change(
            chat_id,
            |rows| rows.gate_raised(request_id),
            |updates| {
                expose();
                self.push_turn_updates(chat_id, updates);
            },
        );
    }

    pub(super) fn rows_gate_resolved(&self, chat_id: &str, request_id: &str) {
        self.change_rows(chat_id, |rows| rows.gate_resolved(request_id));
    }

    /// After a revision the hub encoded: the last turn may be new.
    pub(super) fn rows_revised(&self, chat_id: &str, delta: &DisplayDelta) {
        let last = self.live_turns.last_turn(chat_id, delta);
        self.change_rows(chat_id, |rows| rows.revised(last));
    }

    /// The hub stopped encoding the chat's revisions (no listener, no log).
    /// Nobody holds the chat's rows then, so nothing is sent.
    pub(super) fn rows_untracked(&self, chat_id: &str) {
        self.row_states.quietly(chat_id, ChatRows::untracked);
    }

    /// The `transcript_cleared` notification tells the clients; the wiped
    /// turns get no `turn_update`.
    pub(super) fn rows_cleared(&self, chat_id: &str) {
        self.row_states.quietly(chat_id, ChatRows::cleared);
    }

    pub(super) fn rows_forget(&self, chat_id: &str) {
        self.row_states.forget(chat_id);
    }

    /// The chat's revision generation, read before a resume reads its
    /// snapshot (`SnapshotRows::generation`).
    pub(crate) fn row_generation(&self, chat_id: &str) -> u64 {
        self.row_states.generation(chat_id)
    }

    /// The stamp for a resume snapshot's rows.
    pub(crate) fn snapshot_row_stamp(&self, chat_id: &str, snapshot: SnapshotRows<'_>) -> RowStamp {
        self.row_states.snapshot_stamp(chat_id, snapshot, |gate| {
            self.is_gate_resolved(chat_id, gate)
        })
    }

    /// The stamp for a history page: the hub's own last turn and state.
    pub(crate) fn page_row_stamp(&self, chat_id: &str) -> RowStamp {
        self.row_states.current(chat_id)
    }
}
