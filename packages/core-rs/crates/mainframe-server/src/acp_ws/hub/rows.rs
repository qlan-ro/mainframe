//! The hub's turn-row side (#467): the state stamps `row_states.rs` keeps,
//! turned into `_mainframe.dev/turn_update` frames for the connections that
//! opted into turn rows, and the stamp a snapshot or page carries.

use mainframe_acp::turn_rows::{RowStamp, turn_update_notification};
use mainframe_display::DisplayDelta;
use mainframe_types::acp::extensions::TurnEnd;
use mainframe_types::acp::update::StopReason;

use super::super::facade_conn::StreamOp;
use super::FacadeHub;
use super::row_states::TurnUpdates;

fn turn_end(reason: StopReason) -> TurnEnd {
    match reason {
        StopReason::Cancelled => TurnEnd::Stopped,
        StopReason::Error | StopReason::Refusal => TurnEnd::Error,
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

    pub(super) fn rows_turn_started(&self, chat_id: &str) {
        self.push_turn_updates(chat_id, self.row_states.turn_started(chat_id));
    }

    pub(super) fn rows_turn_finished(&self, chat_id: &str, reason: StopReason) {
        let updates = self.row_states.turn_finished(chat_id, turn_end(reason));
        self.push_turn_updates(chat_id, updates);
    }

    pub(super) fn rows_gate_raised(&self, chat_id: &str, request_id: &str) {
        let updates = self.row_states.gate_raised(chat_id, request_id);
        self.push_turn_updates(chat_id, updates);
    }

    pub(super) fn rows_gate_resolved(&self, chat_id: &str, request_id: &str) {
        let updates = self.row_states.gate_resolved(chat_id, request_id);
        self.push_turn_updates(chat_id, updates);
    }

    /// After a revision the attached clients saw: the last turn may be new.
    pub(super) fn rows_revised(&self, chat_id: &str, delta: &DisplayDelta) {
        let last = self.live_turns.last_turn(chat_id, delta);
        if last.is_some() {
            self.push_turn_updates(chat_id, self.row_states.last_turn(chat_id, last));
        }
    }

    pub(super) fn rows_cleared(&self, chat_id: &str) {
        self.row_states.cleared(chat_id);
    }

    pub(super) fn rows_forget(&self, chat_id: &str) {
        self.row_states.forget(chat_id);
    }

    /// The stamp for rows sent now (a resume snapshot, a history page) whose
    /// transcript's last turn is `last_turn`. `running` and `gate_open` are
    /// what the caller's own read of the chat says.
    pub(crate) fn row_stamp(
        &self,
        chat_id: &str,
        last_turn: Option<String>,
        running: bool,
        gate_open: bool,
    ) -> RowStamp {
        self.row_states
            .stamp(chat_id, last_turn, running, gate_open)
    }

    /// The stamp for a history page: the hub's own last turn and state.
    pub(crate) fn page_row_stamp(&self, chat_id: &str) -> RowStamp {
        self.row_states.current(chat_id)
    }
}
