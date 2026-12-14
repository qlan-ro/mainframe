//! Waiting for a stopped turn to report its end. A `session/cancel` admits
//! the session's next prompt only after it, so the prompt starts new work
//! after the cancelled turn's idle update, and a `session/close` replies
//! only after it.

use std::time::Duration;

use mainframe_chat::chat_manager::ChatManager;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::{RecvError, TryRecvError};

use super::hub::FacadeHub;

/// How long a Stop waits for the stopped turn to report its end.
#[cfg(not(test))]
pub(super) const TURN_END_TIMEOUT: Duration = Duration::from_secs(10);
#[cfg(test)]
pub(super) const TURN_END_TIMEOUT: Duration = Duration::from_secs(2);

/// The turn running when a Stop began, watched from before the Stop so the
/// end it causes is not missed.
pub(crate) struct TurnEnd {
    finished: Receiver<String>,
    working: bool,
}

impl TurnEnd {
    pub(crate) fn watch(hub: &FacadeHub, manager: &ChatManager, chat_id: &str) -> Self {
        let finished = hub.subscribe_turn_finished();
        let working = manager.is_chat_working(chat_id);
        Self { finished, working }
    }

    /// Whether a turn was running when the watch began.
    pub(crate) fn running(&self) -> bool {
        self.working
    }

    /// Whether the turn running when the watch began runs still: it has not
    /// reported its end, so a later turn's work is not taken for it.
    pub(crate) fn goes_on(mut self, manager: &ChatManager, chat_id: &str) -> bool {
        if !self.working {
            return false;
        }
        loop {
            match self.finished.try_recv() {
                Ok(id) if id == chat_id => return false,
                Ok(_) | Err(TryRecvError::Lagged(_)) => {}
                Err(TryRecvError::Empty | TryRecvError::Closed) => break,
            }
        }
        manager.is_chat_working(chat_id)
    }

    /// Whether that turn, if one was running, ended before [`TURN_END_TIMEOUT`].
    pub(crate) async fn ended(mut self, manager: &ChatManager, chat_id: &str) -> bool {
        if !self.working {
            return true;
        }
        let wait = async {
            loop {
                match self.finished.recv().await {
                    Ok(id) if id == chat_id => return,
                    Ok(_) => {}
                    Err(RecvError::Lagged(_)) => {
                        if !manager.is_chat_working(chat_id) {
                            return;
                        }
                    }
                    Err(RecvError::Closed) => return,
                }
            }
        };
        tokio::time::timeout(TURN_END_TIMEOUT, wait).await.is_ok()
    }
}
