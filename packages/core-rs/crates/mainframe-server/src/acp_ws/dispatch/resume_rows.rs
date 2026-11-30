//! A resume for a connection that opted into turn rows (#467): sub-agent
//! cards cut to their last steps in the replay and in the stream it seeds,
//! and the stamp the hub puts on the rows.

use mainframe_acp::encoder::EncodedItem;
use mainframe_acp::{ResumeReplay, turn_rows};
use mainframe_types::acp::update::{SessionState as WireSessionState, SessionUpdate};

use super::super::super::facade_conn::RowReplay;
use super::super::super::hub::FacadeHub;

pub(super) struct RowSeed {
    pub plan: RowReplay,
    /// The containers the stream is seeded with, when cutting the cards
    /// changed any; the replay's own stay whole (the persisted tail and the
    /// revision log are shared with item clients).
    pub containers: Option<Vec<Vec<EncodedItem>>>,
}

/// Whether the replay's closing `state_update` says the turn is running.
fn running(updates: &[SessionUpdate]) -> bool {
    updates.iter().rev().find_map(|update| match update {
        SessionUpdate::StateUpdate(state) => Some(matches!(state, WireSessionState::Running(_))),
        _ => None,
    }) == Some(true)
}

pub(super) fn prepare(hub: &FacadeHub, session_id: &str, replay: &mut ResumeReplay) -> RowSeed {
    let mut containers = replay.containers.clone();
    let trimmed = turn_rows::trim(&mut containers);
    if !replay.incremental {
        turn_rows::trim_updates(&mut replay.updates, &trimmed);
    }
    let gate_open = replay
        .pending_gate
        .as_ref()
        .is_some_and(|gate| !hub.is_gate_resolved(session_id, &gate.request_id));
    let stamp = hub.row_stamp(
        session_id,
        turn_rows::last_turn_id(&replay.containers),
        running(&replay.updates),
        gate_open,
    );
    RowSeed {
        plan: RowReplay {
            stamp,
            incremental: replay.incremental,
            items_before: replay.items_before,
        },
        containers: (containers != replay.containers).then_some(containers),
    }
}
