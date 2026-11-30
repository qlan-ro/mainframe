//! Maps Codex app-server *server requests* (approvals + requestUserInput) onto the
//! Mainframe `ControlRequest`/`ControlResponse` permission flow: `intake.rs`
//! on the way in, `answers.rs` on the way back out, `approval_options.rs` for
//! the option list a gate offers.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{ControlResponse, SessionSink};
use serde_json::{Value, json};

use crate::event_mapper::CurrentTurnPlan;
use crate::jsonrpc::JsonRpcError;
use crate::types::RequestId;

mod answers;
mod approval_options;
mod intake;

use answers::{answer_approval, answer_user_input};

/// `respond(id, result)` — the JSON-RPC reply callback captured per request.
/// An `Err` means the reply never reached the app-server.
pub type RespondFn = Box<dyn Fn(RequestId, Value) -> Result<(), JsonRpcError> + Send + Sync>;

#[derive(Debug, Clone, Default)]
pub struct PlanContext {
    pub plan_mode: bool,
    pub current_turn_plan: Option<CurrentTurnPlan>,
}

struct PendingApproval {
    json_rpc_id: RequestId,
    respond: RespondFn,
    method: String,
    /// The Mainframe-side routed tool name (`ExitPlanMode`/`AskUserQuestion` for
    /// `requestUserInput`, or the approval tool name otherwise).
    tool_name: String,
    /// For `requestUserInput`, rendered option labels — one inner array per option
    /// group in the order Codex emitted them.
    option_labels: Option<Vec<Vec<String>>>,
    /// For `requestUserInput`, the raw question objects (for building the answers map).
    questions: Option<Vec<Value>>,
}

pub struct ApprovalHandler {
    pending: Mutex<HashMap<String, PendingApproval>>,
    plan_context: Mutex<PlanContext>,
    sink: Arc<dyn SessionSink>,
}

impl ApprovalHandler {
    pub fn new(sink: Arc<dyn SessionSink>) -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            plan_context: Mutex::new(PlanContext::default()),
            sink,
        }
    }

    pub(crate) fn has_pending(&self) -> bool {
        !self.pending.lock_recover().is_empty()
    }

    pub fn set_plan_context(&self, ctx: PlanContext) {
        *self.plan_context.lock_recover() = ctx;
    }

    /// Answer the pending request `response` resolves. `Err` when the answer
    /// could not be written, so the turn would otherwise wait on it silently.
    pub fn resolve(&self, response: &ControlResponse) -> Result<(), JsonRpcError> {
        let entry = self.pending.lock_recover().remove(&response.request_id);
        let Some(entry) = entry else {
            tracing::warn!(
                request_id = %response.request_id,
                "no pending approval for requestId"
            );
            return Ok(());
        };
        if entry.method == "item/tool/requestUserInput" {
            answer_user_input(entry, response)
        } else {
            answer_approval(entry, response)
        }
    }

    pub fn handle_resolved(&self, params: &Value) {
        let Some(id) = params.get("requestId") else {
            return;
        };
        let Ok(id) = serde_json::from_value::<RequestId>(id.clone()) else {
            return;
        };
        let request_id = {
            let mut pending = self.pending.lock_recover();
            let request_id = pending
                .iter()
                .find(|(_, entry)| entry.json_rpc_id == id)
                .map(|(request_id, _)| request_id.clone());
            if let Some(request_id) = &request_id {
                pending.remove(request_id);
            }
            request_id
        };
        if let Some(request_id) = request_id {
            self.sink.on_permission_cancelled(&request_id);
        }
    }

    pub(crate) fn cancel_on_exit(&self) {
        let pending = std::mem::take(&mut *self.pending.lock_recover());
        for request_id in pending.keys() {
            self.sink.on_permission_cancelled(request_id);
        }
    }

    pub(crate) fn reject_all(&self) {
        let mut pending = self.pending.lock_recover();
        for (_, entry) in pending.drain() {
            let result = if entry.method == "item/tool/requestUserInput" {
                (entry.respond)(entry.json_rpc_id, json!({ "answers": {} }))
            } else {
                (entry.respond)(entry.json_rpc_id, json!({ "decision": "decline" }))
            };
            if let Err(error) = result {
                tracing::warn!(%error, "pending approval not rejected");
            }
        }
    }
}
