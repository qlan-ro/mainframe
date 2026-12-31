//! Per-chat flags that last until the chat's turn state changes: a Stop under
//! way, and messages waiting for the next turn.

use std::collections::HashSet;

use mainframe_types::chat::ChatStatus;
use mainframe_types::sync::LockExt as _;

use crate::service::OrchestrationService;

impl OrchestrationService {
    /// Stop step 1: end the chat's in-flight calls and refuse late mutating
    /// calls from the stopped turn until that turn ends.
    pub(crate) async fn begin_stop(&self, chat_id: &str) {
        self.mark_stopping(chat_id);
        // No event follows a Stop that had no turn to end, and a flag left
        // behind would refuse every call of the chat's next turn. Read after
        // marking: a turn that ends in between clears the flag either way.
        self.settle_turn(chat_id).await;
    }

    pub(crate) fn mark_stopping(&self, chat_id: &str) {
        // Before the calls end, so the grant ends as a Stop and not with them.
        if let Some(computer) = self.computer() {
            computer.stop(chat_id);
        }
        self.credentials().cancel_inflight(chat_id);
        self.stopping.lock_recover().insert(chat_id.to_string());
    }

    pub(crate) fn is_stopping(&self, chat_id: &str) -> bool {
        self.stopping.lock_recover().contains(chat_id)
    }

    pub(crate) fn hold(&self, chat_id: &str) {
        self.held.lock_recover().insert(chat_id.to_string());
    }

    /// What a Stop leaves in the outbox waits for the next turn, so it starts none.
    pub(crate) fn hold_undelivered(&self, chat_id: &str) {
        if self.outbox.has_for(chat_id) {
            self.hold(chat_id);
        }
    }

    pub(crate) fn is_held(&self, chat_id: &str) -> bool {
        self.held.lock_recover().contains(chat_id)
    }

    pub(crate) fn release(&self, chat_id: &str) {
        self.held.lock_recover().remove(chat_id);
    }

    // Stop can leave queued prompts paused, so the chat still reports working.
    pub(crate) async fn settle_turn(&self, chat_id: &str) {
        let (stopping, held) = (self.is_stopping(chat_id), self.is_held(chat_id));
        if !stopping && !held {
            return;
        }
        let running = match self.port.chat(chat_id).await {
            // A closed chat has no next turn to wait for.
            Ok(chat) => chat
                .filter(|c| !matches!(c.status, ChatStatus::Ended | ChatStatus::Archived))
                .map(|c| c.turn_running()),
            Err(err) => {
                tracing::warn!(chat_id, error = %err, "failed to read a chat's turn state");
                return;
            }
        };
        if stopping && running != Some(true) {
            self.stopping.lock_recover().remove(chat_id);
        }
        // A stopped turn that has not ended yet is not the next one.
        if held && running.is_none_or(|running| running && !stopping) {
            self.release(chat_id);
        }
    }

    /// Every chat [`Self::settle_turn`] may have something to drop for.
    pub(crate) fn unsettled(&self) -> HashSet<String> {
        let mut unsettled = self.stopping.lock_recover().clone();
        unsettled.extend(self.held.lock_recover().iter().cloned());
        unsettled
    }
}
