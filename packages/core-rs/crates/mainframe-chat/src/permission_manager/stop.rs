//! A Stop withdraws the requests it covers before it interrupts the CLI, then
//! settles them if the interrupt worked or restores them if it failed. In
//! between, an answer can neither count nor be dropped for good. Requests it
//! keeps stay in the queue, and the first of them takes the front when the
//! Stop withdrew the request that held it.

use mainframe_types::adapter::ControlRequest;

use super::PermissionManager;

/// What a Stop took from a chat's queue.
#[derive(Debug, Default)]
pub(crate) struct Withdrawal {
    requests: Vec<ControlRequest>,
    /// Every request id the queue held, front first.
    order: Vec<String>,
    /// The kept request that took the front from a withdrawn one, not yet raised.
    exposed: Option<String>,
}

impl PermissionManager {
    /// The session ended: every request waiting on it is settled at once.
    pub(crate) fn end_session(&mut self, chat_id: &str) -> Vec<String> {
        self.clear_interrupted(chat_id);
        let withdrawal = self.withdraw(chat_id, |_| true);
        self.settle(chat_id, withdrawal).0
    }

    /// Every request waiting on `chat_id`, front first.
    pub(crate) fn pending(&self, chat_id: &str) -> Vec<ControlRequest> {
        let queue = self.pending_permissions.get(chat_id);
        queue
            .map(|queue| queue.iter().cloned().collect())
            .unwrap_or_default()
    }

    /// Take the requests waiting on `chat_id` that the Stop `covers`, while it
    /// decides on them.
    pub(crate) fn withdraw(
        &mut self,
        chat_id: &str,
        covers: impl Fn(&ControlRequest) -> bool,
    ) -> Withdrawal {
        let Some(queue) = self.pending_permissions.remove(chat_id) else {
            return Withdrawal::default();
        };
        let order: Vec<String> = queue.iter().map(|r| r.request_id.clone()).collect();
        let front_taken = queue.front().is_some_and(&covers);
        let (requests, left): (Vec<_>, Vec<_>) = queue.into_iter().partition(|r| covers(r));
        let exposed = left.first().filter(|_| front_taken);
        let exposed = exposed.map(|request| request.request_id.clone());
        if !left.is_empty() {
            self.pending_permissions
                .insert(chat_id.to_string(), left.into());
        }
        if !requests.is_empty() {
            let held = self.stopping.entry(chat_id.to_string()).or_default();
            held.extend(requests.iter().map(|request| request.request_id.clone()));
        }
        Withdrawal {
            requests,
            order,
            exposed,
        }
    }

    /// The Stop worked: each request it still holds is remembered as
    /// cancelled, so a late answer is dropped. Returns their ids, and the
    /// kept request that now holds the front unraised.
    pub(crate) fn settle(
        &mut self,
        chat_id: &str,
        withdrawal: Withdrawal,
    ) -> (Vec<String>, Option<ControlRequest>) {
        let settled: Vec<String> = withdrawal
            .requests
            .into_iter()
            .map(|request| request.request_id)
            .filter(|id| self.take_stopping(chat_id, id))
            .collect();
        for id in &settled {
            self.remember_cancelled(chat_id, id);
        }
        (settled, self.exposed(chat_id, withdrawal.exposed))
    }

    /// The Stop failed: what it still holds goes back where it waited, ahead
    /// of anything raised since. A request the CLI cancelled meanwhile stays
    /// gone. Returns the kept request that now holds the front unraised.
    pub(crate) fn restore(
        &mut self,
        chat_id: &str,
        withdrawal: Withdrawal,
    ) -> Option<ControlRequest> {
        let kept: Vec<ControlRequest> = withdrawal
            .requests
            .into_iter()
            .filter(|request| self.take_stopping(chat_id, &request.request_id))
            .collect();
        if !kept.is_empty() {
            let queue = self.pending_permissions.remove(chat_id);
            let mut merged: Vec<ControlRequest> = queue.into_iter().flatten().chain(kept).collect();
            let place = |id: &str| withdrawal.order.iter().position(|held| held == id);
            merged.sort_by_key(|request| place(&request.request_id).unwrap_or(usize::MAX));
            self.pending_permissions
                .insert(chat_id.to_string(), merged.into());
        }
        self.exposed(chat_id, withdrawal.exposed)
    }

    fn exposed(&self, chat_id: &str, exposed: Option<String>) -> Option<ControlRequest> {
        let front = self.get_pending(chat_id)?;
        (Some(&front.request_id) == exposed.as_ref()).then(|| front.clone())
    }

    pub(crate) fn is_stopping(&self, chat_id: &str, request_id: &str) -> bool {
        self.stopping
            .get(chat_id)
            .is_some_and(|held| held.contains(request_id))
    }

    pub(super) fn take_stopping(&mut self, chat_id: &str, request_id: &str) -> bool {
        let Some(held) = self.stopping.get_mut(chat_id) else {
            return false;
        };
        let taken = held.remove(request_id);
        if held.is_empty() {
            self.stopping.remove(chat_id);
        }
        taken
    }
}
