//! Which sessions this connection holds, and which of them ACP counts as
//! active: a session is active from a successful `session/new` or
//! `session/resume` reply until `session/close`, a detach, or the chat's end.

use mainframe_types::sync::LockExt as _;

use super::{FacadeConnection, PendingGate};

impl FacadeConnection {
    /// The chats this connection holds a session on.
    pub(crate) fn attached_chats(&self) -> Vec<String> {
        self.locked_sessions().keys().cloned().collect()
    }

    /// Drop the session's stream state, gates, prompt lock and membership.
    /// A gate the client still holds is withdrawn, since no answer from it
    /// counts any more. Pruning weak entries never replaces a lock held by a
    /// running prompt.
    pub fn forget_chat(&self, chat_id: &str) {
        self.deactivate(chat_id);
        self.locked_sessions().remove(chat_id);
        self.forget_children(chat_id);
        let gates = self.take_session_gates(chat_id);
        self.withdraw_gates(gates);
        self.prompt_locks.prune();
    }

    pub(crate) fn activate(&self, chat_id: &str) {
        self.active.lock_recover().insert(chat_id.to_string());
    }

    /// Whether the session was active.
    pub(crate) fn deactivate(&self, chat_id: &str) -> bool {
        self.config.forget(chat_id);
        self.active.lock_recover().remove(chat_id)
    }

    pub(crate) fn active_chats(&self) -> Vec<String> {
        self.active.lock_recover().iter().cloned().collect()
    }

    pub(crate) fn is_active(&self, chat_id: &str) -> bool {
        self.active.lock_recover().contains(chat_id)
    }

    /// Remove and return the gates this connection holds open for `chat_id`,
    /// keyed by the request id they went out under.
    pub(crate) fn take_session_gates(&self, chat_id: &str) -> Vec<(String, PendingGate)> {
        let mut gates = self.locked_gates();
        let ids: Vec<String> = gates
            .iter()
            .filter(|(_, gate)| gate.chat_id == chat_id)
            .map(|(id, _)| id.clone())
            .collect();
        ids.into_iter()
            .filter_map(|id| gates.remove(&id).map(|gate| (id, gate)))
            .collect()
    }
}
