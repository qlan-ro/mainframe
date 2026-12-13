//! The hook `session/close` and `session/delete` share for requests a
//! connection still holds open on a session. Close withdraws them at once.
//! Delete takes them out before it stops the session, so the stop's own gate
//! resolution cannot answer them first. It withdraws them once the session
//! stopped and puts them back when it would not stop.

use std::sync::Arc;

use mainframe_acp::{gate_request_id, rpc};

use super::super::facade_conn::{FacadeConnection, PendingGate};

pub(super) struct PendingRequests {
    connection: Arc<FacadeConnection>,
    gates: Vec<(String, PendingGate)>,
}

impl PendingRequests {
    pub(super) fn take(connection: &Arc<FacadeConnection>, session_id: &str) -> Self {
        Self {
            connection: Arc::clone(connection),
            gates: connection.take_session_gates(session_id),
        }
    }

    /// Each permission request goes back to the client as `$/cancel_request`.
    pub(super) fn withdraw(self) {
        for (_, gate) in self.gates {
            let request_id = gate_request_id(&gate.request.request_id);
            self.connection
                .send_json(&rpc::cancel_request_notification(&request_id));
        }
    }

    /// The client never heard otherwise, so its answer still applies.
    pub(super) fn restore(self) {
        for (rpc_id, gate) in self.gates {
            self.connection.restore_gate(&rpc_id, gate);
        }
    }
}
