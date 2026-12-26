//! A client's answer to a daemon-initiated gate: a `session/request_permission`
//! or an `elicitation/create` form. `handle_gate_answer` is `dispatch.rs`'s
//! only call in. An answer that approves nothing (a dismissal, an option never
//! offered, content the form does not allow, an error) is one deny, so the
//! provider is answered once and every other view is withdrawn.

use mainframe_acp::{AnswerOutcome, GateAnswerError, deny_gate, parse_gate_reply};
use mainframe_chat::permission_handler::PermissionError;
use mainframe_types::acp::jsonrpc::{JsonRpcOutcome, JsonRpcResponse, RequestId};
use mainframe_types::adapter::ControlResponse;
use tracing::{debug, warn};

use super::super::facade_conn::{FacadeConnection, PendingGate};
use super::super::hub::FacadeHub;
use super::super::ports::GatePort;

pub(super) async fn handle_gate_answer(
    response: JsonRpcResponse,
    hub: &FacadeHub,
    ports: &dyn GatePort,
    connection: &std::sync::Arc<FacadeConnection>,
) {
    let Some(RequestId::String(rpc_id)) = response.id.clone() else {
        debug!("response with no recognizable id dropped");
        return;
    };
    let Some(pending) = connection.peek_gate(&rpc_id) else {
        debug!(rpc_id, "answer to a gate no longer open here dropped");
        return;
    };
    let control = match response.outcome {
        JsonRpcOutcome::Result { result } => decide(&rpc_id, &pending, result),
        JsonRpcOutcome::Error { error } => {
            warn!(
                rpc_id,
                code = error.code,
                "client answered a gate with an error, denying it"
            );
            deny_gate(&pending.request)
        }
    };
    apply_control_response(&rpc_id, pending, control, hub, ports, connection).await;
}

fn decide(rpc_id: &str, pending: &PendingGate, result: serde_json::Value) -> ControlResponse {
    match parse_gate_reply(pending.kind, &pending.request, result) {
        Ok(control) => control,
        Err(GateAnswerError::Cancelled) => {
            debug!(rpc_id, "gate dismissed, denying it");
            deny_gate(&pending.request)
        }
        Err(error) => {
            warn!(rpc_id, ?error, "gate answer approves nothing, denying it");
            deny_gate(&pending.request)
        }
    }
}

/// Remove the connection's own pending entry, claim the gate on the hub, and
/// forward to the port — restoring both on a transport failure.
async fn apply_control_response(
    rpc_id: &str,
    pending: PendingGate,
    control: ControlResponse,
    hub: &FacadeHub,
    ports: &dyn GatePort,
    connection: &std::sync::Arc<FacadeConnection>,
) {
    let request_id = pending.request.request_id.clone();
    connection.remove_gate(rpc_id);
    match hub.claim_gate(&pending.chat_id, &request_id) {
        AnswerOutcome::AlreadyResolved => {
            debug!(rpc_id, "late answer to a resolved gate");
        }
        AnswerOutcome::Apply => {
            if let Err(err) = ports.respond_to_permission(&pending.chat_id, control).await {
                // Release the claim and restore the entry under the SAME id: a
                // transport failure must not strand the CLI on a gate the
                // client believes it already answered.
                hub.release_gate(&pending.chat_id, &request_id);
                if matches!(
                    err,
                    PermissionError::BackgroundWork(_) | PermissionError::ModeRefused(_)
                ) {
                    // The client let go of the request when it answered.
                    connection.deliver_gate(&pending.chat_id, &pending.request);
                } else {
                    connection.restore_gate(rpc_id, pending);
                }
                warn!(rpc_id, error = %err, "respond_to_permission failed");
            }
        }
    }
}

#[cfg(test)]
#[path = "gate_answers_tests.rs"]
mod tests;
