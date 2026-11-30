//! A resume for a connection that opted into turn rows (#467): sub-agent
//! cards cut to their last steps in the replay, its reply and the stream it
//! seeds, and the stamp the hub puts on the rows.

use mainframe_acp::encoder::EncodedItem;
use mainframe_acp::resume::ResumePort;
use mainframe_acp::{ItemCount, ResumeReplay, set_item_count, turn_rows};
use mainframe_types::acp::jsonrpc::JsonRpcResponse;
use mainframe_types::acp::update::SessionUpdate;

use super::super::super::facade_conn::RowReplay;
use super::super::super::hub::{FacadeHub, SnapshotRows};

pub(super) struct RowSeed {
    pub plan: RowReplay,
    /// The containers the stream is seeded with, when cutting the cards
    /// changed any; the replay's own stay whole (the persisted tail and the
    /// revision log are shared with item clients).
    pub containers: Option<Vec<Vec<EncodedItem>>>,
    /// The reply, its `itemCount` saying what this connection gets.
    pub reply: JsonRpcResponse,
}

fn item_frames(updates: &[SessionUpdate]) -> usize {
    updates
        .iter()
        .filter(|update| !matches!(update, SessionUpdate::StateUpdate(_)))
        .count()
}

/// Cut `replay` for a turn-rows connection and stamp it. `generation` is the
/// chat's row generation read before the snapshot was.
pub(super) fn prepare(
    hub: &FacadeHub,
    session_id: &str,
    generation: u64,
    replay: &mut ResumeReplay,
    response: &JsonRpcResponse,
    ports: &dyn ResumePort,
) -> RowSeed {
    let mut containers = replay.containers.clone();
    let trimmed = turn_rows::trim(&mut containers);
    if replay.incremental {
        turn_rows::trim_changed(
            &mut replay.updates,
            &replay.containers,
            &containers,
            &trimmed,
            &replay.preview_ids,
        );
    } else {
        turn_rows::trim_updates(&mut replay.updates, &trimmed);
    }
    let mut reply = response.clone();
    if !trimmed.is_empty() {
        let count = match replay.item_count {
            ItemCount::Sent => item_frames(&replay.updates),
            ItemCount::Snapshot => containers.iter().map(Vec::len).sum(),
        };
        set_item_count(&mut reply, count);
    }
    let stamp = hub.snapshot_row_stamp(
        session_id,
        SnapshotRows {
            generation,
            last_turn: turn_rows::last_turn_id(&replay.containers),
            open_gate: replay
                .pending_gate
                .as_ref()
                .map(|gate| gate.request_id.as_str()),
            running: ports.is_running(session_id),
        },
    );
    let restamp = if replay.incremental {
        turn_rows::restamped_turns(&replay.updates, &turn_rows::turn_order(&containers))
    } else {
        Vec::new()
    };
    RowSeed {
        plan: RowReplay {
            stamp,
            incremental: replay.incremental,
            restamp,
            oldest_cut: replay.oldest_cut,
        },
        containers: (!trimmed.is_empty()).then_some(containers),
        reply,
    }
}
