//! Stopping a session for `session/cancel`, `session/close` and
//! `session/delete`, in order with its admissions from every connection. A
//! Stop and an admission each queue at the session's gate as they arrive,
//! and each takes the gate in turn. A Stop waits only for the admissions
//! ahead of it; a prompt behind it is admitted once the stopped turn has
//! ended, so neither the Stop's pause nor the stopped turn's end holds it,
//! and an admission looks for its withdrawal only once past the gate. From
//! its arrival the Stop holds the session's queue, so a turn that ends while
//! it waits releases none of the prompts it withdraws.

use std::future::Future;
use std::sync::Arc;

use mainframe_acp::prompt::TakeBack;
use mainframe_chat::chat_manager::PendingStop;
use mainframe_types::acp::extensions::PromptWithdrawal;
use mainframe_types::sync::LockExt as _;

use super::super::facade_conn::SessionLockWait;
use super::{PromptDesk, Waiter};

/// A Stop queued at the session's gate, with the held prompts it withdrew.
pub(crate) struct SessionStop {
    desk: Arc<PromptDesk>,
    session: String,
    held: Vec<String>,
    turn: SessionLockWait,
    /// Holds the session's queue from the Stop's arrival until it has run.
    _queue: Option<PendingStop>,
}

impl SessionStop {
    /// Once the admissions under way are done, carries out the withdrawals
    /// and then runs `stop`. Later admissions wait for it to return.
    pub(crate) async fn run<T>(self, stop: impl Future<Output = T>) -> T {
        let _turn = self.turn.guard().await;
        for message_id in &self.held {
            self.desk.carry_out(&self.session, message_id).await;
        }
        stop.await
    }
}

impl PromptDesk {
    /// A place at `session`'s gate, in the order of this call.
    pub(crate) fn enter_gate(&self, session: &str) -> SessionLockWait {
        SessionLockWait::enqueue(self.gates.get(session))
    }

    /// Queues a Stop at `session`'s gate now (see [`Self::stop_at`]).
    pub(super) fn begin_stop(
        self: &Arc<Self>,
        session: &str,
        reason: impl Fn(&[Waiter]) -> PromptWithdrawal,
    ) -> SessionStop {
        self.stop_at(session, self.enter_gate(session), reason)
    }

    /// Withdraws every prompt `session` holds that is not inserted, for the
    /// reason `reason` gives its waiting attempts, for a Stop at `turn`, a
    /// place taken no later than now: a prompt claimed before is covered, and
    /// one claimed after queues behind the Stop.
    pub(super) fn stop_at(
        self: &Arc<Self>,
        session: &str,
        turn: SessionLockWait,
        reason: impl Fn(&[Waiter]) -> PromptWithdrawal,
    ) -> SessionStop {
        let queue = self.port.pending_stop(session);
        let held = self.ledger.lock_recover().withdraw_session(session, reason);
        self.withdrawn.notify_waiters();
        SessionStop {
            desk: Arc::clone(self),
            session: session.to_owned(),
            held,
            turn,
            _queue: queue,
        }
    }

    /// Carries out the withdrawal asked for held message `message_id`:
    /// back to whoever still waits on it, else parked for the user.
    pub(super) async fn carry_out(&self, session: &str, message_id: &str) {
        let take = self.ledger.lock_recover().take_back(session, message_id);
        if let Some(take) = take {
            self.take_back(session, message_id, take).await;
        }
    }

    pub(super) async fn take_back(&self, session: &str, message_id: &str, take: TakeBack) {
        match take {
            TakeBack::Withdraw => self.port.withdraw(session, message_id).await,
            TakeBack::Park => self.port.park(session, message_id).await,
        }
    }
}
