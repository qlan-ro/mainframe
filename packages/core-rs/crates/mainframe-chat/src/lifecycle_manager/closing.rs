//! An archive's or project removal's hold on its chats: no session starts in one while it tears down.
use super::*;

/// How a start's wait for the start slot ended.
pub(crate) enum StartSlot {
    Claimed(FlightClaim),
    /// Another start finished first.
    Joined,
    /// An archive or project removal holds the chat: the start fails rather
    /// than wait, since the caller may hold a lock the teardown needs.
    Closing,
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

    pub(crate) fn is_closing(&self, chat_id: &str) -> bool {
        self.guards.lock_recover().closing.contains_key(chat_id)
    }

    /// Whether a send, a start, a stop or a compaction is under way in the chat.
    pub(crate) fn has_flight(&self, chat_id: &str) -> bool {
        let g = self.guards.lock_recover();
        g.sending.contains_key(chat_id)
            || g.starting.contains_key(chat_id)
            || g.interrupting.contains_key(chat_id)
            || g.maintenance.contains_key(chat_id)
    }

    /// The flight that keeps `chat_id` from freezing for a move, if any.
    pub(crate) fn move_flight(&self, chat_id: &str) -> Option<&'static str> {
        let g = self.guards.lock_recover();
        if g.closing.contains_key(chat_id) {
            Some("closing")
        } else if g.maintenance.contains_key(chat_id) {
            Some("compacting")
        } else if g.interrupting.contains_key(chat_id) {
            Some("stopping")
        } else {
            None
        }
    }
}
