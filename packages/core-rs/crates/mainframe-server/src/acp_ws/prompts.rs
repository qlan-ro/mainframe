//! The ACP v2 prompt lifecycle for facade connections. A `session/prompt` is
//! answered once its user message is inserted, with that message's id, or
//! with the error that kept it out. `session/cancel`, `$/cancel_request` and
//! `session/close` withdraw what is not inserted yet. Attempts that share an
//! idempotency key share one submission, from any connection.

use std::sync::{Arc, Mutex};

use mainframe_acp::prompt::{
    Claim, PromptLedger, SubmissionId, parse_cancel, parse_cancel_request, parse_prompt,
    prompt_cancelled, prompt_response,
};
use mainframe_acp::rpc;
use mainframe_types::acp::extensions::PromptWithdrawal;
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest, RequestId};
use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use super::facade_conn::FacadeConnection;

mod admit;
mod port;
pub use port::PromptPort;

/// Every facade connection's pending prompts, by session.
pub struct PromptDesk {
    ledger: Mutex<PromptLedger<Waiter>>,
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
            port,
        }
    }

    /// `session/prompt`, on the socket loop: a retry of an inserted key is
    /// answered at once, one of a pending key joins it, any other prompt is
    /// admitted in arrival order.
    pub(crate) fn prompt(
        self: &Arc<Self>,
        request: JsonRpcRequest,
        connection: &Arc<FacadeConnection>,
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
            Claim::Admit(id) => self.admit(id, parsed, connection),
        }
    }

    /// `session/cancel`: this connection's prompts received before it and not
    /// inserted are withdrawn; then, in the session's queue order, the
    /// session stops.
    pub(crate) fn cancel_session(
        self: &Arc<Self>,
        params: Option<Value>,
        connection: &Arc<FacadeConnection>,
    ) {
        let Some(session) = parse_cancel(params) else {
            return;
        };
        let held = self.withdraw(&session, PromptWithdrawal::SessionCancel, connection);
        let turn = connection.enqueue_prompt_lock(&session);
        let desk = Arc::clone(self);
        tokio::spawn(async move {
            let _turn = turn.guard().await;
            desk.take_back(&session, held).await;
            desk.port.stop(&session).await;
        });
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
            tokio::spawn(async move { desk.take_back(&session, vec![message_id]).await });
        }
    }

    /// `session/close` from `connection`: its prompts to `session` that are
    /// not inserted are withdrawn and answer `-32800`. Call it on the socket
    /// loop when the close arrives, and await what it returns in the close's
    /// turn of the session queue, before the session stops.
    #[expect(
        dead_code,
        reason = "the session/close handler of the session lifecycle calls it"
    )]
    pub(crate) fn close_session(
        self: &Arc<Self>,
        session: &str,
        connection: &Arc<FacadeConnection>,
    ) -> impl Future<Output = ()> + Send + 'static {
        let held = self.withdraw(session, PromptWithdrawal::Closed, connection);
        let (desk, session) = (Arc::clone(self), session.to_owned());
        async move { desk.take_back(&session, held).await }
    }

    /// The connection ended: nobody answers its requests any more, but their
    /// prompts stay queued and still record their keys.
    pub(crate) fn connection_closed(&self, connection: &Arc<FacadeConnection>) {
        self.ledger
            .lock_recover()
            .drop_waiters(|waiter| waiter.on(connection));
    }

    fn withdraw(
        &self,
        session: &str,
        reason: PromptWithdrawal,
        connection: &Arc<FacadeConnection>,
    ) -> Vec<String> {
        let mut ledger = self.ledger.lock_recover();
        ledger.withdraw(session, reason, |waiter| waiter.on(connection))
    }

    async fn take_back(&self, session: &str, held: Vec<String>) {
        for message_id in held {
            self.port.withdraw(session, &message_id).await;
        }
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
