//! Production `ResumePort`/`GatePort` over the live `ChatManager`: the impl
//! the resume port's docs in `mainframe-acp` promise (`resume_snapshot` →
//! `get_resume_snapshot`) and the gate-apply seam.

use std::sync::Arc;

use mainframe_acp::resume::{ResumePort, ResumeSnapshot, SnapshotReader, SnapshotReply};
use mainframe_chat::chat_manager::ChatManager;
use mainframe_chat::permission_handler::PermissionError;
use mainframe_types::BoxFuture;
use mainframe_types::acp::jsonrpc::JsonRpcErrorObject;
use mainframe_types::adapter::{ControlRequest, ControlResponse};

#[derive(Clone)]
pub struct ManagerPorts {
    manager: Option<Arc<ChatManager>>,
}

impl ManagerPorts {
    pub fn new(manager: Option<Arc<ChatManager>>) -> Self {
        Self { manager }
    }
}

fn history_load_error(
    chat_id: &str,
    error: mainframe_adapter_api::AdapterError,
) -> JsonRpcErrorObject {
    tracing::debug!(chat_id, code = -32603, "resume history load failed");
    mainframe_acp::rpc::internal_error(&error.to_string())
}

impl ResumePort for ManagerPorts {
    fn try_resume_snapshot<'a>(
        &'a self,
        session_id: &'a str,
    ) -> BoxFuture<'a, Result<ResumeSnapshot, JsonRpcErrorObject>> {
        Box::pin(async move {
            let Some(manager) = &self.manager else {
                return Ok(self.resume_snapshot(session_id).await);
            };
            manager
                .try_read_resume_snapshot(session_id, |messages, streaming, pending| {
                    ResumeSnapshot {
                        messages: messages.to_vec(),
                        streaming,
                        pending,
                    }
                })
                .await
                .map_err(|(error, _)| history_load_error(session_id, error))
        })
    }

    fn read_snapshot<'a>(
        &'a self,
        session_id: &'a str,
        read: SnapshotReader<'a>,
    ) -> BoxFuture<'a, SnapshotReply> {
        Box::pin(async move {
            match &self.manager {
                Some(manager) => manager
                    .try_read_resume_snapshot(session_id, read)
                    .await
                    .map_err(|(error, _)| history_load_error(session_id, error)),
                None => Ok(read(&[], None, Vec::new())),
            }
        })
    }

    fn unemitted_display_ordinals(&self, session_id: &str) -> Vec<usize> {
        self.manager.as_ref().map_or_else(Vec::new, |manager| {
            manager.unemitted_display_ordinals(session_id)
        })
    }

    fn read_messages<'a>(
        &'a self,
        session_id: &'a str,
        read: mainframe_acp::resume::MessageReader<'a>,
    ) -> mainframe_acp::resume::BoxFuture<'a, ()> {
        Box::pin(async move {
            match &self.manager {
                Some(manager) => {
                    manager
                        .read_resume_snapshot(session_id, |messages, _, _| read(messages))
                        .await
                }
                None => read(&[]),
            }
        })
    }

    fn resume_snapshot<'a>(
        &'a self,
        session_id: &'a str,
    ) -> mainframe_acp::resume::BoxFuture<'a, ResumeSnapshot> {
        Box::pin(async move {
            match &self.manager {
                Some(manager) => {
                    let snapshot = manager.get_resume_snapshot(session_id).await;
                    ResumeSnapshot {
                        messages: snapshot.messages,
                        streaming: snapshot.streaming,
                        pending: snapshot.pending,
                    }
                }
                None => ResumeSnapshot {
                    messages: Vec::new(),
                    streaming: None,
                    pending: Vec::new(),
                },
            }
        })
    }

    fn is_running(&self, session_id: &str) -> bool {
        self.manager
            .as_ref()
            .is_some_and(|manager| manager.is_chat_working(session_id))
    }

    fn gate_runs_apart(&self, session_id: &str, request: &ControlRequest) -> bool {
        self.manager
            .as_ref()
            .is_some_and(|manager| manager.gate_runs_apart(session_id, request))
    }

    fn turn_started_at_ms(&self, session_id: &str) -> Option<i64> {
        self.manager
            .as_ref()
            .and_then(|manager| manager.turn_started_at_ms(session_id))
    }
}

/// The gate-apply seam: kept a plain trait, not a direct `ChatManager` call,
/// so `apply_gate_answer` can be driven by a failing double in tests without
/// spinning up a real session.
pub trait GatePort: Send + Sync {
    fn respond_to_permission<'a>(
        &'a self,
        chat_id: &'a str,
        response: ControlResponse,
    ) -> BoxFuture<'a, Result<(), PermissionError>>;
}

impl GatePort for ManagerPorts {
    fn respond_to_permission<'a>(
        &'a self,
        chat_id: &'a str,
        response: ControlResponse,
    ) -> BoxFuture<'a, Result<(), PermissionError>> {
        Box::pin(async move {
            match &self.manager {
                Some(manager) => manager.respond_to_permission(chat_id, response).await,
                None => Err(PermissionError::ManagerUnavailable),
            }
        })
    }
}
