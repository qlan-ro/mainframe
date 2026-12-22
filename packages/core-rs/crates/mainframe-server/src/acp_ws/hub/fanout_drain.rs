//! The catch-up a buffer drains into a freshly seeded stream.

use mainframe_acp::ThrottledFrame;
use mainframe_acp::stream::SessionStream;

use super::super::super::facade_conn::{FacadeConnection, SessionSlot, StreamOp};
use super::{ResumeSeed, now_ms, run_op};

/// Replay everything buffered while the snapshot was in flight through the
/// freshly seeded `stream`, in arrival order, so each op emits the frames it
/// would have emitted live — behind the replay, never folded into it.
///
/// A buffered raise of a gate in `redelivered` is dropped, because the replay
/// just sent that same request itself. A raise of a gate closed meanwhile
/// goes nowhere either: it is sent only while the connection holds the gate
/// (`FacadeConnection::send_throttled`).
pub(in crate::acp_ws::hub) fn drain_into(
    stream: &mut SessionStream,
    buffered: SessionSlot,
    connection: &FacadeConnection,
    redelivered: &[String],
) -> Vec<ThrottledFrame> {
    let SessionSlot::AwaitingSeed { pending } = buffered else {
        return Vec::new();
    };
    let now = now_ms();
    let opted_in = connection.is_revision_cursors_opted_in();
    let mut frames = Vec::new();
    for op in pending {
        if let StreamOp::Gate { rpc_id, .. } = &op
            && redelivered.contains(rpc_id)
        {
            continue;
        }
        frames.extend(run_op(stream, op, now, opted_in));
    }
    frames
}

impl ResumeSeed<'_> {
    /// The resume's catch-up, without buffered progress: the follow-up
    /// already restated the current value.
    pub(in crate::acp_ws::hub) fn catch_up(
        &self,
        stream: &mut SessionStream,
        mut buffered: SessionSlot,
        connection: &FacadeConnection,
    ) -> Vec<ThrottledFrame> {
        if let SessionSlot::AwaitingSeed { pending } = &mut buffered {
            pending.retain(|op| !matches!(op, StreamOp::Progress(_)));
        }
        drain_into(stream, buffered, connection, self.redelivered_gates)
    }
}
