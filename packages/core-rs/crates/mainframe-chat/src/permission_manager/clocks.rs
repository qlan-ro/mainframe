//! When an unanswered question of an Unattended chat goes on without the person.
use std::collections::BTreeMap;

use mainframe_types::adapter::ControlRequest;
use mainframe_types::unattended::{QUESTION_WAIT_MS, may_go_on_alone};

use super::PermissionManager;

impl PermissionManager {
    pub(crate) fn chats_shown_requests(&self) -> Vec<String> {
        self.raised.keys().cloned().collect()
    }

    /// Starts the clock of each question shown and not timed yet, and forgets
    /// those of questions gone. A chat that left Unattended has none. True when
    /// one started.
    pub(crate) fn start_clocks(&mut self, chat_id: &str, unattended: bool, now: i64) -> bool {
        if !unattended {
            self.clocks.remove(chat_id);
            return false;
        }
        let shown: Vec<ControlRequest> = self.raised(chat_id);
        let clocks = self.clocks.entry(chat_id.to_owned()).or_default();
        clocks.retain(|id, _| shown.iter().any(|request| &request.request_id == id));
        let before = clocks.len();
        for request in shown.iter().filter(|request| may_go_on_alone(request)) {
            let id = request.request_id.clone();
            clocks.entry(id).or_insert(Some(now + QUESTION_WAIT_MS));
        }
        clocks.len() > before
    }

    /// The question waits for the person. False when it has no clock.
    pub(crate) fn stop_clock(&mut self, chat_id: &str, request_id: &str) -> bool {
        let clocks = self.clocks.get_mut(chat_id);
        clocks
            .and_then(|clocks| clocks.get_mut(request_id))
            .is_some_and(|clock| clock.take().is_some())
    }

    /// When each question shown goes on, in epoch ms.
    pub(crate) fn clocks(&self, chat_id: &str) -> BTreeMap<String, i64> {
        let clocks = self.clocks.get(chat_id).into_iter().flatten();
        clocks
            .filter(|(id, _)| self.is_raised(chat_id, id))
            .filter_map(|(id, clock)| Some((id.clone(), (*clock)?)))
            .collect()
    }
}
