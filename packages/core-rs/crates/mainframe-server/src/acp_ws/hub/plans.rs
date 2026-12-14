//! Plans ride each attached connection's session FIFO, so one never overtakes
//! the content before it, and a resume in flight receives it as catch-up.

use dashmap::DashSet;
use mainframe_acp::plans;
use mainframe_types::acp::update::SessionUpdate;
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::TodoItem;

use super::super::facade_conn::StreamOp;
use super::FacadeHub;

/// The `(chat, request)` pairs of gates whose plan-mode proposal is shown.
#[derive(Default)]
pub(super) struct Proposals(DashSet<(String, String)>);

impl FacadeHub {
    pub(super) fn handle_todos_changed(&self, chat_id: &str, todos: &[TodoItem]) {
        self.push_plan(chat_id, plans::todo_plan(todos));
    }

    /// Sent ahead of the gate, so a client holds the plan its request asks about.
    pub(super) fn propose_plan(&self, chat_id: &str, request: &ControlRequest) {
        let Some(update) = plans::proposal(request) else {
            return;
        };
        self.proposals
            .0
            .insert((chat_id.to_string(), request.request_id.clone()));
        self.push_plan(chat_id, update);
    }

    pub(super) fn withdraw_proposal(&self, chat_id: &str, request_id: &str) {
        let key = (chat_id.to_string(), request_id.to_string());
        if self.proposals.0.remove(&key).is_some() {
            self.push_plan(chat_id, plans::proposal_removed(request_id));
        }
    }

    pub(super) fn forget_proposals(&self, chat_id: &str) {
        self.proposals.0.retain(|(chat, _)| chat != chat_id);
    }

    fn push_plan(&self, chat_id: &str, update: SessionUpdate) {
        match serde_json::to_string(&plans::notification(chat_id, update)) {
            Ok(payload) => self.apply_stream_op(
                chat_id,
                StreamOp::Raw {
                    payload,
                    gate_rpc_id: None,
                },
            ),
            Err(error) => tracing::warn!(%error, chat_id, "could not serialize a plan"),
        }
    }
}
