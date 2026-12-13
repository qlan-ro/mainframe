//! The ACP v2 prompt lifecycle for facade connections. A `session/prompt` is
//! answered once its user message is inserted, with that message's id, or
//! with the error that kept it out. `$/cancel_request` withdraws one prompt
//! that is not inserted yet; `session/cancel` and `session/close` withdraw
//! every such prompt the session holds, from every connection, and stop its
//! work. Attempts that share an idempotency key share one submission, from
//! any connection.

use std::sync::{Arc, Mutex};

use mainframe_acp::prompt::{
    Claim, PromptLedger, SubmissionId, parse_cancel, parse_cancel_request, parse_prompt,
    prompt_cancelled, prompt_response,
};
use mainframe_acp::rpc;
use mainframe_chat::chat_manager::ChatManager;
use mainframe_runtime::sync::KeyedMutex;
use mainframe_types::acp::extensions::PromptWithdrawal;
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest, RequestId};
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use super::facade_conn::FacadeConnection;
use super::hub::FacadeHub;

mod admit;
mod port;
mod stop;
#[cfg(test)]
pub(crate) use port::NoCommands;
pub use port::{PromptPort, SlashResolver};
pub(crate) use stop::SessionStop;

/// Every facade connection's pending prompts, by session.
pub struct PromptDesk {
    ledger: Mutex<PromptLedger<Waiter>>,
    /// Per session: admissions and Stops take it one at a time.
    gates: KeyedMutex,
    port: Arc<dyn PromptPort>,
}

/// One `session/prompt` request waiting for its answer.
struct Waiter {
    connection: Arc<FacadeConnection>,
    request_id: Option<RequestId>,
}

/// How a submission ended. Short of insertion, a withdrawal recorded first
/// decides the answer.
enum Outcome {
    Inserted(String),
    Withdrawn(PromptWithdrawal),
    Failed(JsonRpcErrorObject),
}

impl Waiter {
    fn on(&self, connection: &Arc<FacadeConnection>) -> bool {
        Arc::ptr_eq(&self.connection, connection)
    }

    fn answer(&self, reply: &Result<Value, JsonRpcErrorObject>) {
        let id = self.request_id.clone();
        match reply {
            Ok(result) => self
                .connection
                .send_json(&rpc::success_response(id, result.clone())),
            Err(error) => self
                .connection
                .send_json(&rpc::error_response(id, error.clone())),
        }
    }
}

impl PromptDesk {
    pub fn new(port: Arc<dyn PromptPort>) -> Self {
        Self {
            ledger: Mutex::default(),
            gates: KeyedMutex::default(),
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
                waiter.answer(&Ok(prompt_response(&message_id)))
            }
            Claim::Joined => {}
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
        if let Some((session, Some(message_id))) = found {
            let desk = Arc::clone(self);
            tokio::spawn(async move { desk.port.withdraw(&session, &message_id).await });
        }
    }

    /// `session/close` from `connection`, on the socket loop for a session
    /// active there: like `session/cancel`, with this connection's prompts
    /// answered as closed. Run the returned Stop in the close's turn.
    pub(crate) fn close_session(
        self: &Arc<Self>,
        session: &str,
        connection: &Arc<FacadeConnection>,
    ) -> SessionStop {
        self.begin_stop(session, |waiters| {
            if waiters.iter().any(|waiter| waiter.on(connection)) {
                PromptWithdrawal::Closed
            } else {
                PromptWithdrawal::SessionCancel
            }
        })
    }

    /// The connection ended: nobody answers its requests any more, but their
    /// prompts stay queued and still record their keys.
    pub(crate) fn connection_closed(&self, connection: &Arc<FacadeConnection>) {
        self.ledger
            .lock_recover()
            .drop_waiters(|waiter| waiter.on(connection));
    }

    /// Settles submission `id` and answers every attempt waiting on it.
    fn finish(&self, session: &str, id: SubmissionId, outcome: Outcome) {
        let inserted = match &outcome {
            Outcome::Inserted(message_id) => Some(message_id.as_str()),
            Outcome::Withdrawn(_) | Outcome::Failed(_) => None,
        };
        let settlement = self.ledger.lock_recover().settle(session, id, inserted);
        let reply = match (outcome, settlement.withdrawal) {
            (Outcome::Inserted(message_id), _) => Ok(prompt_response(&message_id)),
            (_, Some(reason)) | (Outcome::Withdrawn(reason), None) => Err(prompt_cancelled(reason)),
            (Outcome::Failed(error), None) => Err(error),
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
