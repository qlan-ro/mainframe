//! Waiting for a stopped turn to report its end. A `session/cancel` admits
//! the session's next prompt only after it, so the prompt starts new work
//! after the cancelled turn's idle update, and a `session/close` replies
//! only after it.

use std::time::Duration;

use mainframe_adapter_claude::session::INTERRUPT_FALLBACK;
use mainframe_chat::chat_manager::ChatManager;
use tokio::sync::broadcast::{Receiver, error::RecvError};

use super::hub::FacadeHub;

/// How long a Stop waits for the stopped turn to report its end: past the
/// SIGINT an unresponsive Claude turn gets, with time for that to end it.
pub(super) const TURN_END_TIMEOUT: Duration =
    INTERRUPT_FALLBACK.saturating_add(Duration::from_secs(5));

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
