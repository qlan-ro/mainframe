//! The archive's hold on its chats: no session starts in one while it tears down.
use super::*;

/// How a start's wait for the start slot ended.
pub(crate) enum StartSlot {
    Claimed(FlightClaim),
    /// Another start finished first.
    Joined,
    /// An archive of the chat finished first.
    AfterClose,
}

impl ChatLifecycleManager {
    /// Holds off new starts of every chat in `chat_ids`, then waits out those
    /// already in flight. Dropping the claims lets starts in again.
    pub(crate) async fn claim_closing(&self, chat_ids: &[&str]) -> Vec<FlightClaim> {
        let claims = loop {
            let held = {
                let g = self.guards.lock_recover();
                match chat_ids.iter().find_map(|id| g.closing.get(id)) {
                    Some(waiter) => waiter,
                    None => {
                        break chat_ids
                            .iter()
                            .filter_map(|id| g.closing.claim(id).ok())
                            .collect::<Vec<_>>();
                    }
                }
            };
            held.wait().await;
        };
        for chat_id in chat_ids {
            self.await_starting(chat_id).await;
        }
        claims
    }

    /// The archive a start waited for went through, so the chat must not run again.
    pub(super) fn closed_for_good(&self, chat_id: &str) -> bool {
        match self.shared.deps.chats_get(chat_id) {
            Ok(None) => true,
            Ok(Some(chat)) => chat.status == ChatStatus::Archived,
            Err(_) => false,
        }
    }
}
