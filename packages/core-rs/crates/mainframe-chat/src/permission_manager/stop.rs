//! A Stop withdraws every request before it interrupts the CLI, then settles
//! them if the interrupt worked or restores them if it failed. In between, an
//! answer can neither count nor be dropped for good.

use mainframe_types::adapter::ControlRequest;

use super::PermissionManager;

impl PermissionManager {
    /// The session ended: every request waiting on it is settled at once.
    pub(crate) fn end_session(&mut self, chat_id: &str) -> Vec<String> {
        self.clear_interrupted(chat_id);
        let requests = self.withdraw(chat_id);
        self.settle(chat_id, requests)
    }

    /// Take every request waiting on `chat_id` while a Stop decides on them.
    pub(crate) fn withdraw(&mut self, chat_id: &str) -> Vec<ControlRequest> {
        let requests: Vec<ControlRequest> = self
            .pending_permissions
            .remove(chat_id)
            .map(Vec::from)
            .unwrap_or_default();
        if !requests.is_empty() {
            let held = self.stopping.entry(chat_id.to_string()).or_default();
            held.extend(requests.iter().map(|request| request.request_id.clone()));
        }
        requests
    }

    /// The Stop worked: each request it still holds is remembered as
    /// cancelled, so a late answer is dropped. Returns their ids.
    pub(crate) fn settle(&mut self, chat_id: &str, requests: Vec<ControlRequest>) -> Vec<String> {
        let settled: Vec<String> = requests
            .into_iter()
            .map(|request| request.request_id)
            .filter(|id| self.take_stopping(chat_id, id))
            .collect();
        for id in &settled {
            self.remember_cancelled(chat_id, id);
        }
        settled
    }

    /// The Stop failed: what it still holds goes back ahead of anything
    /// raised since. A request the CLI cancelled meanwhile stays gone.
    pub(crate) fn restore(&mut self, chat_id: &str, requests: Vec<ControlRequest>) {
        let kept: Vec<ControlRequest> = requests
            .into_iter()
            .filter(|request| self.take_stopping(chat_id, &request.request_id))
            .collect();
        if kept.is_empty() {
            return;
        }
        let queue = self
            .pending_permissions
            .entry(chat_id.to_string())
            .or_default();
        for request in kept.into_iter().rev() {
            queue.push_front(request);
        }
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
