//! Maps Codex app-server *server requests* (approvals + requestUserInput) onto the
//! Mainframe `ControlRequest`/`ControlResponse` permission flow: `intake.rs`
//! on the way in, `answers.rs` on the way back out, `approval_options.rs` for
//! the option list a gate offers.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{ControlResponse, SessionSink};
use serde_json::{Value, json};

use crate::event_mapper::CurrentTurnPlan;
use crate::jsonrpc::JsonRpcError;
use crate::types::RequestId;

mod answers;
mod approval_options;
mod intake;
mod mcp_approval;
mod question_answers;
mod started_edits;
mod terminal_input;

use crate::question_log::QuestionLog;
use answers::{answer_approval, answer_user_input, question_ids};
use started_edits::StartedEdit;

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
    terminal_decisions: Option<Vec<String>>,
    /// The Mainframe-side routed tool name (`ExitPlanMode`/`AskUserQuestion` for
    /// `requestUserInput`, or the approval tool name otherwise).
    tool_name: String,
    /// For `requestUserInput`, rendered option labels — one inner array per option
    /// group in the order Codex emitted them.
    option_labels: Option<Vec<Vec<String>>>,
    /// For `requestUserInput`, the raw question objects (for building the answers map).
    questions: Option<Vec<Value>>,
    /// The call the request belongs to: an `AskUserQuestion`'s record id.
    tool_use_id: String,
}

pub struct ApprovalHandler {
    pending: Mutex<HashMap<String, PendingApproval>>,
    plan_context: Mutex<PlanContext>,
    unattended: AtomicBool,
    sink: Arc<dyn SessionSink>,
    question_log: Mutex<Option<Arc<QuestionLog>>>,
    started_edits: Mutex<HashMap<String, StartedEdit>>,
}

impl ApprovalHandler {
    pub fn new(sink: Arc<dyn SessionSink>) -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            plan_context: Mutex::new(PlanContext::default()),
            unattended: AtomicBool::new(false),
            sink,
            question_log: Mutex::new(None),
            started_edits: Mutex::new(HashMap::new()),
        }
    }

    pub(crate) fn has_pending(&self) -> bool {
        !self.pending.lock_recover().is_empty()
    }

    pub fn set_plan_context(&self, ctx: PlanContext) {
        *self.plan_context.lock_recover() = ctx;
    }

    /// Whether the chat runs tools without asking its owner.
    pub(crate) fn set_unattended(&self, unattended: bool) {
        self.unattended.store(unattended, Ordering::Relaxed);
    }

    /// Where answered `AskUserQuestion` requests are drawn and kept.
    pub(crate) fn set_question_log(&self, log: Arc<QuestionLog>) {
        *self.question_log.lock_recover() = Some(log);
    }

    fn question_log(&self) -> Option<Arc<QuestionLog>> {
        self.question_log.lock_recover().clone()
    }

    /// A question that will get no answer draws nothing more.
    fn withdraw(&self, entry: &PendingApproval) {
        if entry.tool_name == "AskUserQuestion"
            && let Some(log) = self.question_log()
        {
            log.withdrawn(&entry.tool_use_id);
        }
    }

    /// Answer the pending request `response` resolves. `Err` when the answer
    /// could not be written, so the turn would otherwise wait on it silently.
    /// The request stays pending until its answer is queued, so a retry after
    /// a full stdin queue still finds it.
    pub fn resolve(&self, response: &ControlResponse) -> Result<(), JsonRpcError> {
        let mut pending = self.pending.lock_recover();
        let Some(entry) = pending.get(&response.request_id) else {
            tracing::warn!(
                request_id = %response.request_id,
                "no pending approval for requestId"
            );
            return Ok(());
        };
        if entry.method != "item/tool/requestUserInput" {
            answer_approval(entry, response)?;
            pending.remove(&response.request_id);
            return Ok(());
        }
        let record = (entry.tool_name == "AskUserQuestion").then(|| {
            let questions = question_ids(entry, response);
            let answers = question_answers::recorded_answers(&questions, response);
            (entry.tool_use_id.clone(), answers)
        });
        answer_user_input(entry, response)?;
        pending.remove(&response.request_id);
        drop(pending);
        if let (Some((id, answers)), Some(log)) = (record, self.question_log()) {
            log.answered(&id, answers);
        }
        Ok(())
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
            let entry = request_id.as_ref().and_then(|id| pending.remove(id));
            if let Some(entry) = &entry {
                self.withdraw(entry);
            }
            request_id
        };
        if let Some(request_id) = request_id {
            self.sink.on_permission_cancelled(&request_id);
        }
    }

    pub(crate) fn cancel_on_exit(&self) {
        let pending = std::mem::take(&mut *self.pending.lock_recover());
        for (request_id, entry) in &pending {
            self.withdraw(entry);
            self.sink.on_permission_cancelled(request_id);
        }
    }

    pub(crate) fn reject_all(&self) {
        let mut pending = self.pending.lock_recover();
        for (_, entry) in pending.drain() {
            self.withdraw(&entry);
            let rejection = match entry.method.as_str() {
                "item/tool/requestUserInput" => json!({ "answers": {} }),
                mcp_approval::METHOD => mcp_approval::rejection(),
                _ if entry.terminal_decisions.is_some() => json!({ "decision": "cancel" }),
                _ => json!({ "decision": "decline" }),
            };
            if let Err(error) = (entry.respond)(entry.json_rpc_id, rejection) {
                tracing::warn!(%error, "pending approval not rejected");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_adapter_api::test_support::NullSink;

    #[test]
    fn rejecting_all_cancels_pending_terminal_input() {
        let handler = ApprovalHandler::new(Arc::new(NullSink));
        let replies = Arc::new(Mutex::new(Vec::new()));
        let captured = replies.clone();
        handler.handle_request(
            "item/commandExecution/requestApproval",
            &json!({"kind":"writeStdin", "threadId":"thread-1", "turnId":"turn-1",
                "itemId":"command-1", "approvalId":"stdin-1", "command":"yes",
                "availableDecisions":["accept", "cancel"]}),
            RequestId::Number(7),
            Box::new(move |id, reply| {
                captured.lock_recover().push((id, reply));
                Ok(())
            }),
        );
        handler.reject_all();
        assert_eq!(
            *replies.lock_recover(),
            vec![(RequestId::Number(7), json!({"decision":"cancel"}))]
        );
    }
}
