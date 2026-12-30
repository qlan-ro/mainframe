//! The ACP v2 prompt lifecycle for facade connections. A `session/prompt` is
//! answered once its user message is inserted, with that message's id, or
//! with the error that kept it out. `$/cancel_request` withdraws one prompt
//! that is not inserted yet; `session/cancel` and `session/close` withdraw
//! every such prompt the session holds, from every connection, and stop its
//! work. A withdrawn prompt nobody waits on any more (its sender's socket
//! closed) is parked in the queue instead, for the user, and a retry of its
//! key, from any connection, takes it back: one key makes one submission.

use std::sync::{Arc, Mutex};

use mainframe_acp::prompt::{
    Claim, PromptLedger, SubmissionId, parse_cancel, parse_cancel_request, parse_prompt,
    prompt_cancelled, prompt_response,
};
use mainframe_acp::rpc;
use mainframe_chat::chat_manager::ChatManager;
use mainframe_runtime::sync::KeyedMutex;
use mainframe_types::acp::extensions::{PromptDraft, PromptWithdrawal};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest, RequestId};
use mainframe_types::sync::LockExt as _;
use serde_json::Value;
use tokio::sync::Notify;

use super::facade_conn::{FacadeConnection, SessionLockWait};
use super::hub::FacadeHub;

mod admit;
mod port;
mod stop;
pub(crate) use admit::keyed_message_id;
#[cfg(test)]
pub(crate) use port::NoCommands;
pub use port::{PromptPort, SlashResolver};
pub(crate) use stop::SessionStop;

/// Every facade connection's pending prompts, by session.
pub struct PromptDesk {
    ledger: Mutex<PromptLedger<Waiter>>,
    /// Per session: admissions and Stops take it one at a time.
    gates: KeyedMutex,
    /// Told after the ledger records a withdrawal.
    withdrawn: Notify,
    port: Arc<dyn PromptPort>,
}

/// One `session/prompt` request waiting for its answer.
struct Waiter {
    connection: Arc<FacadeConnection>,
    request_id: Option<RequestId>,
}

/// How a submission ended. Short of insertion, a withdrawal recorded first
/// decides the answer. A prompt taken back from the queue for a withdrawal
/// carries what the queue last held.
enum Outcome {
    Inserted(String),
    Withdrawn(PromptWithdrawal, Option<PromptDraft>),
    Failed(JsonRpcErrorObject),
}

/// The answer every attempt waiting on one submission gets.
enum Reply {
    Inserted(Value),
    Withdrawn(PromptWithdrawal, Option<PromptDraft>),
    Failed(JsonRpcErrorObject),
}

impl Waiter {
    fn on(&self, connection: &Arc<FacadeConnection>) -> bool {
        Arc::ptr_eq(&self.connection, connection)
    }

    /// The draft goes only to a connection that opted into `queuedPrompts`.
    fn answer(&self, reply: &Reply) {
        let id = self.request_id.clone();
        let frame = match reply {
            Reply::Inserted(result) => rpc::success_response(id, result.clone()),
            Reply::Withdrawn(reason, draft) => {
                let draft = draft
                    .as_ref()
                    .filter(|_| self.connection.is_queued_prompts_opted_in());
                rpc::error_response(id, prompt_cancelled(*reason, draft.cloned()))
            }
            Reply::Failed(error) => rpc::error_response(id, error.clone()),
        };
        self.connection.send_json(&frame);
    }
}

impl PromptDesk {
    pub fn new(port: Arc<dyn PromptPort>) -> Self {
        Self {
            ledger: Mutex::default(),
            gates: KeyedMutex::default(),
            withdrawn: Notify::new(),
            port,
        }
    }

    /// The desk over the daemon's chats, as the facade's hub sees them.
    pub fn for_chats(manager: Arc<ChatManager>, hub: Arc<FacadeHub>) -> Self {
        Self::new(Arc::new(port::ChatPort { manager, hub }))
    }

    /// `session/prompt`, on the socket loop: a retry of an inserted key is
    /// answered at once, one of a pending key joins it, any other prompt is
    /// admitted in arrival order.
    pub(crate) fn prompt(
        self: &Arc<Self>,
        request: JsonRpcRequest,
        connection: &Arc<FacadeConnection>,
        resolver: Arc<dyn SlashResolver>,
    ) {
        let parsed = match parse_prompt(request.params) {
            Ok(parsed) => parsed,
            Err(error) => return connection.send_json(&rpc::error_response(request.id, error)),
        };
        let waiter = Waiter {
            connection: Arc::clone(connection),
            request_id: request.id,
        };
        let key = parsed.idempotency_key.as_deref();
        let claim = self
            .ledger
            .lock_recover()
            .claim(&parsed.session_id, key, waiter);
        match claim {
            Claim::Inserted { message_id, waiter } => {
                waiter.answer(&Reply::Inserted(prompt_response(&message_id)))
            }
            Claim::Joined => {}
            Claim::Rejoined { message_id } => {
                let (desk, session) = (Arc::clone(self), parsed.session_id);
                tokio::spawn(async move { desk.port.reclaim(&session, &message_id).await });
            }
            Claim::Admit(id) => self.admit(id, parsed, connection, resolver),
        }
    }

    /// `session/cancel`, on the socket loop: every prompt the session holds
    /// that is not inserted yet, from any connection, is withdrawn and taken
    /// back, then the session's work stops, and a later prompt is admitted
    /// once the stopped turn has ended.
    pub(crate) fn cancel_session(self: &Arc<Self>, params: Option<Value>) {
        let Some(session) = parse_cancel(params) else {
            return;
        };
        let stop = self.begin_stop(&session, |_| PromptWithdrawal::SessionCancel);
        let desk = Arc::clone(self);
        tokio::spawn(async move { stop.run(desk.port.stop(&session)).await });
    }

    /// `$/cancel_request` for one of this connection's prompts: its
    /// submission is withdrawn unless it is already inserted.
    pub(crate) fn cancel_request(
        self: &Arc<Self>,
        params: Option<Value>,
        connection: &Arc<FacadeConnection>,
    ) {
        let Some(request_id) = parse_cancel_request(params) else {
            return;
        };
        let named = |waiter: &Waiter| {
            waiter.on(connection) && waiter.request_id.as_ref() == Some(&request_id)
        };
        let found = self.ledger.lock_recover().withdraw_request(named);
        self.withdrawn.notify_waiters();
        if let Some((session, Some(message_id))) = found {
            let desk = Arc::clone(self);
            tokio::spawn(async move { desk.carry_out(&session, &message_id).await });
        }
    }

    /// `session/close` from `connection` for a session active there, at the
    /// gate place `place` the close took as it arrived: like
    /// `session/cancel`, with this connection's prompts answered as closed.
    /// Run the returned Stop in the close's turn.
    pub(crate) fn close_session(
        self: &Arc<Self>,
        session: &str,
        connection: &Arc<FacadeConnection>,
        place: SessionLockWait,
    ) -> SessionStop {
        self.stop_at(session, place, |waiters| {
            if waiters.iter().any(|waiter| waiter.on(connection)) {
                PromptWithdrawal::Closed
            } else {
                PromptWithdrawal::SessionCancel
            }
        })
    }

    /// `session/delete`, once no connection has the session active, at the
    /// gate place `place` the delete took as it arrived: like
    /// `session/close`, with every waiting prompt answered as closed.
    pub(crate) fn delete_session(
        self: &Arc<Self>,
        session: &str,
        place: SessionLockWait,
    ) -> SessionStop {
        self.stop_at(session, place, |_| PromptWithdrawal::Closed)
    }

    /// The connection ended: nobody answers its requests any more, but their
    /// prompts stay queued and still record their keys.
    pub(crate) fn connection_closed(&self, connection: &Arc<FacadeConnection>) {
        self.ledger
            .lock_recover()
            .drop_waiters(|waiter| waiter.on(connection));
    }

    /// `session` was deleted: its keys are forgotten once every attempt
    /// still waiting on it is answered.
    pub(crate) fn release_session(&self, session: &str) {
        self.ledger.lock_recover().release_session(session);
    }

    /// Settles submission `id` and answers every attempt waiting on it. A
    /// draft goes out only with the withdrawal the ledger recorded, never for
    /// a prompt a queue control removed.
    fn finish(&self, session: &str, id: SubmissionId, outcome: Outcome) {
        let inserted = match &outcome {
            Outcome::Inserted(message_id) => Some(message_id.as_str()),
            Outcome::Withdrawn(..) | Outcome::Failed(_) => None,
        };
        let settlement = self.ledger.lock_recover().settle(session, id, inserted);
        let reply = match (outcome, settlement.withdrawal) {
            (Outcome::Inserted(message_id), _) => Reply::Inserted(prompt_response(&message_id)),
            (Outcome::Withdrawn(_, draft), Some(reason)) => Reply::Withdrawn(reason, draft),
            (_, Some(reason)) | (Outcome::Withdrawn(reason, _), None) => {
                Reply::Withdrawn(reason, None)
            }
            (Outcome::Failed(error), None) => Reply::Failed(error),
        };
        for waiter in &settlement.waiters {
            waiter.answer(&reply);
        }
    }
}

#[cfg(test)]
#[path = "prompts_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "prompts_tests_client.rs"]
mod test_client;

#[cfg(test)]
#[path = "prompts_tests_cancel.rs"]
mod cancel_tests;

#[cfg(test)]
#[path = "prompts_tests_keys.rs"]
mod key_tests;

#[cfg(test)]
#[path = "prompts_tests_failures.rs"]
mod failure_tests;

#[cfg(test)]
#[path = "prompts_tests_close.rs"]
mod close_tests;

#[cfg(test)]
#[path = "prompts_tests_commands.rs"]
mod command_tests;

#[cfg(test)]
#[path = "prompts_tests_delete.rs"]
mod delete_tests;

#[cfg(test)]
#[path = "prompts_tests_draft.rs"]
mod draft_tests;

#[cfg(test)]
#[path = "prompts_tests_interactions.rs"]
mod interaction_tests;

#[cfg(test)]
#[path = "prompts_tests_stop.rs"]
mod stop_tests;

#[cfg(test)]
#[path = "prompts_tests_codex_stop.rs"]
mod codex_stop_tests;

#[cfg(test)]
#[path = "prompts_tests_tasks.rs"]
mod task_tests;

#[cfg(test)]
#[path = "prompts_tests_steer.rs"]
mod steer_tests;

#[cfg(test)]
#[path = "prompts_tests_orphans.rs"]
mod orphan_tests;
