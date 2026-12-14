//! The catch-up a buffer drains into a freshly seeded stream.

use mainframe_acp::ThrottledFrame;
use mainframe_acp::stream::SessionStream;

use super::super::super::facade_conn::{FacadeConnection, SessionSlot, StreamOp};
use super::{ResumeSeed, now_ms, run_op};

/// Replay everything buffered while the snapshot was in flight through the
/// freshly seeded `stream`, in arrival order, so each op emits the frames it
/// would have emitted live — behind the replay, never folded into it.
///
/// Two buffered gate raises are dropped instead. The one `redelivered_gate`
/// names, because the replay just sent that same request itself. And any
/// raise the connection no longer holds as pending: whatever removed it (an
/// answer, `handle_gate_resolved`'s `$/cancel_request`, a withdrawal) has
/// already settled it with the client, so forwarding the raise behind that
/// would leave the client a live gate the daemon has already closed.
pub(in crate::acp_ws::hub) fn drain_into(
    stream: &mut SessionStream,
    buffered: SessionSlot,
    connection: &FacadeConnection,
    redelivered_gate: Option<&str>,
) -> Vec<ThrottledFrame> {
    let SessionSlot::AwaitingSeed { pending } = buffered else {
        return Vec::new();
    };
    let now = now_ms();
    let opted_in = connection.is_revision_cursors_opted_in();
    let mut frames = Vec::new();
    for op in pending {
        if let StreamOp::Raw {
            gate_rpc_id: Some(id),
            ..
        } = &op
            // Takes the gates lock while the sessions lock is held. Every path
            // that nests the two takes `sessions` first — the replay's
            // `deliver_gate` does too — so the order cannot cycle.
            && (Some(id.as_str()) == redelivered_gate || connection.peek_gate(id).is_none())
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
        drain_into(stream, buffered, connection, self.redelivered_gate)
    }
}
