//! [`ChatRelease`]: the per-chat re-check and release the scanner drives.

use mainframe_types::chat::ProcessState;
use mainframe_types::settings::HistoryReleaseConfig;
use tracing::debug;

use super::*;
use crate::chat_manager::ChatShared;
use crate::lifecycle_manager::ChatLifecycleManager;
use crate::message_cache::ReleaseOutcome;

/// Releases one chat's display state at a time, built from the manager's
/// shared state like `ChatOffload`.
pub struct ChatRelease {
    shared: Arc<ChatShared>,
    lifecycle: Arc<ChatLifecycleManager>,
}

impl ChatRelease {
    pub(crate) fn new(shared: Arc<ChatShared>, lifecycle: Arc<ChatLifecycleManager>) -> Self {
        Self { shared, lifecycle }
    }

    fn try_release(&self, chat_id: &str, idle_before: i64) {
        // Read before any check: a use or a view that starts and ends while
        // the checks run still moves it, and the release then refuses.
        let seen = self.shared.messages.lock_recover().activity(chat_id);
        if let Some(reason) = self.blocker(chat_id, idle_before) {
            debug!(chat_id, reason, "kept chat display");
            return;
        }
        // The last viewer check runs under the cache lock that every viewer's
        // touch takes before it attaches: a viewer attached by now is seen
        // here, and one attaching later finds the display already released.
        let outcome = self
            .shared
            .messages
            .lock_recover()
            .release_display_if(chat_id, seen, || !self.shared.is_viewed(chat_id));
        match outcome {
            ReleaseOutcome::Kept => return,
            ReleaseOutcome::Released => info!(chat_id, "released chat display"),
            ReleaseOutcome::LogOnly => {
                debug!(chat_id, "released a revision log a viewer left behind");
            }
        }
        // The hub drops the chat's revision log unless a connection attached
        // meanwhile; a later resume starts a new epoch.
        self.lifecycle.notify_display_released(chat_id);
    }

    /// Why the chat must keep its display state, or `None` when it may go.
    fn blocker(&self, chat_id: &str, idle_before: i64) -> Option<&'static str> {
        let cell = self.shared.active(chat_id)?;
        let active = cell.lock_recover().clone();
        let chat = &active.chat;
        if chat.process_state == Some(Some(ProcessState::Working))
            || active.running_since_ms.is_some()
            || active.turn_started_at.is_some()
        {
            return Some("working");
        }
        let orchestration = &chat.orchestration;
        if orchestration.has_running_delegated_task || !orchestration.active_child_ids.is_empty() {
            return Some("delegated work");
        }
        if !self.shared.orchestration.agent_outbox(chat_id).is_empty() {
            return Some("agent outbox");
        }
        if release_idle_since(active.session.as_ref(), active.last_used_at)
            .is_none_or(|last| last >= idle_before)
        {
            return Some("recently used");
        }
        if self.shared.permissions.lock_recover().has_pending(chat_id) {
            return Some("pending permission");
        }
        let maintenance_queue_empty = self
            .shared
            .deps
            .idle_queue_list(chat_id)
            .is_ok_and(|queue| queue.is_empty());
        if !self.shared.queued_for_chat(chat_id).is_empty() || !maintenance_queue_empty {
            return Some("queued message");
        }
        if !self.shared.deps.tracker_list_live(chat_id).is_empty() {
            return Some("background task");
        }
        if self.shared.is_viewed(chat_id) {
            return Some("viewed");
        }
        None
    }
}

impl DisplayReleaser for ChatRelease {
    fn release_after_ms(&self) -> BoxFuture<'_, Option<i64>> {
        Box::pin(async move {
            let raw = mainframe_services::settings::read_setting(
                self.shared.deps.settings(),
                "general",
                "historyRelease.idleMinutes",
            )
            .await;
            HistoryReleaseConfig::from_stored(raw.as_deref()).idle_ms()
        })
    }

    fn holds_display(&self, chat_id: &str) -> bool {
        self.shared.messages.lock_recover().holds_display(chat_id)
    }

    fn is_viewed(&self, chat_id: &str) -> bool {
        self.shared.is_viewed(chat_id)
    }

    fn release<'a>(&'a self, chat_id: &'a str, idle_before: i64) -> BoxFuture<'a, ()> {
        self.try_release(chat_id, idle_before);
        Box::pin(async {})
    }
}
