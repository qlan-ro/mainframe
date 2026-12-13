//! A gate raise fanned out to every attached connection, each in the form
//! it renders.

use mainframe_types::adapter::ControlRequest;
use tracing::warn;

use super::super::facade_conn::StreamOp;
use super::fanout::deliver_op;
use super::{FacadeHub, now_ms};

impl FacadeHub {
    /// Register and deliver a gate raise in one pass over one snapshot of
    /// the attached connections. Two passes let a connection that attached in
    /// between receive the request with no pending entry to correlate its
    /// answer against — the answer would then be discarded. Registration
    /// stays ahead of the send (it is unconditional and immediate; only the
    /// send rides the throttle FIFO). Each connection gets the gate in the
    /// form it can render (`FacadeConnection::present_gate`).
    pub(super) fn raise_gate(&self, chat_id: &str, request: &ControlRequest) {
        let now = now_ms();
        let rpc_id = super::rpc_id_string(&request.request_id);
        for connection in self.attached_connections(chat_id) {
            let (kind, frame) = connection.present_gate(chat_id, request);
            let Ok(payload) = serde_json::to_string(&frame) else {
                warn!(chat_id, "failed to serialize a gate request");
                continue;
            };
            connection.register_gate(chat_id, request, kind);
            let opted_in = connection.is_revision_cursors_opted_in();
            let mut sessions = connection.locked_sessions();
            deliver_op(
                &connection,
                chat_id,
                &mut sessions,
                StreamOp::Raw {
                    payload,
                    gate_rpc_id: Some(rpc_id.clone()),
                },
                now,
                opted_in,
            );
        }
    }
}
