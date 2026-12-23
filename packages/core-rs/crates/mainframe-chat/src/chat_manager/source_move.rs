//! Chats that stay readable and take no input: the source of a session that
//! moved to another worker, a chat on its way to another member, and a removed
//! bot's conversations.
use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Holds `chat_id`'s input lock while it is idle. Every send, queued input
    /// and task result waits on the returned guard; once
    /// `session_moves::commit` records the move, each refuses for good.
    pub async fn lock_idle_for_move(
        &self,
        chat_id: &str,
    ) -> Result<tokio::sync::OwnedMutexGuard<()>, SendError> {
        let lock = self.handoff_locks.get(&format!("maintenance:{chat_id}"));
        let guard = lock.clone().lock_owned().await;
        self.shared.maintenance.begin_move(chat_id, &lock);
        if let Some(reason) = self.move_blocker(chat_id)? {
            let message = format!("This session is not idle ({reason}). Move it once it is.");
            return Err(AdapterError::DeliveryRejected(message).into());
        }
        Ok(guard)
    }

    /// Waits for `chat_id`'s input lock whatever the chat is doing, for a
    /// source that already moved.
    pub async fn lock_moved_source(&self, chat_id: &str) -> tokio::sync::OwnedMutexGuard<()> {
        self.handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await
    }

    /// Ends the provider session of a chat that moved: its agent's timers live
    /// there and would start turns on the original. Its launch processes and
    /// tunnels end too, unless another chat runs in that directory. `held` is
    /// the chat's input lock. A session that will not stop keeps its handle, so a later
    /// call tries again.
    pub async fn stop_moved_source(&self, chat_id: &str, held: &tokio::sync::OwnedMutexGuard<()>) {
        self.reread_move(chat_id);
        self.stop_resting_source(chat_id, held).await;
        self.lifecycle.release_moved_scope(chat_id).await;
    }

    /// [`Self::stop_moved_source`] for a chat that may still come back: its copy
    /// is on its way to another member.
    pub async fn stop_resting_source(
        &self,
        chat_id: &str,
        _held: &tokio::sync::OwnedMutexGuard<()>,
    ) {
        self.lifecycle.orchestration().stopping(chat_id).await;
        if let Err(error) = self.lifecycle.stop_with_tasks(chat_id).await {
            tracing::warn!(chat_id, %error, "the session of a moved chat did not stop");
        }
    }

    /// Tells every client where the chat went, after that was recorded.
    pub fn announce_move(&self, chat_id: &str) {
        self.reread_move(chat_id);
        self.emit_chat_updated(chat_id);
    }

    fn reread_move(&self, chat_id: &str) {
        let Some(cell) = self.get_active(chat_id) else {
            return;
        };
        match self.shared.deps.chats_get(chat_id) {
            Ok(stored) => cell.lock_recover().chat.moved = stored.and_then(|chat| chat.moved),
            Err(error) => tracing::warn!(chat_id, %error, "couldn't read where a chat moved"),
        }
    }

    pub(super) fn refuse_if_read_only(&self, chat_id: &str) -> Result<(), SendError> {
        let message = match self.shared.deps.read_only(chat_id)? {
            None => return Ok(()),
            Some(ReadOnly::Moved) => {
                "This session moved to another worker. Continue it there.".to_owned()
            }
            Some(ReadOnly::HandingOver) => {
                "This chat is on its way to a teammate, who has its latest state. Take it back to continue here."
                    .to_owned()
            }
            Some(ReadOnly::Removed(bot)) => {
                format!("{bot} was removed. You can still read this conversation.")
            }
        };
        Err(AdapterError::DeliveryRejected(message).into())
    }

    /// Pauses the queue of a chat that takes no more input, so what waits in
    /// it can still be copied or removed. True when it did.
    pub(super) fn pause_if_read_only(&self, chat_id: &str) -> Result<bool, SendError> {
        let reason = match self.shared.deps.read_only(chat_id)? {
            None => return Ok(false),
            Some(ReadOnly::Moved) => "This session moved".to_owned(),
            Some(ReadOnly::HandingOver) => "This chat is on its way to a teammate".to_owned(),
            Some(ReadOnly::Removed(bot)) => format!("{bot} was removed"),
        };
        // A result let past an earlier pause would otherwise be tried forever.
        self.shared.drop_pause_overrides(chat_id);
        if self.shared.pause_maintenance_queue(chat_id, &reason) {
            self.notify_queue_changed(chat_id);
        }
        Ok(true)
    }

    /// What keeps the chat from resting, or `None` when it is idle.
    pub fn move_blocker(&self, chat_id: &str) -> Result<Option<&'static str>, SendError> {
        if let Some(flight) = self.lifecycle.move_flight(chat_id) {
            return Ok(Some(flight));
        }
        if self.shared.maintenance.active(chat_id) {
            return Ok(Some("compacting"));
        }
        let Some(chat) = self.try_get_chat(chat_id)? else {
            let missing = format!("Chat {chat_id} not found");
            return Err(AdapterError::DeliveryRejected(missing).into());
        };
        let running = self.get_active(chat_id).is_some_and(|cell| {
            let active = cell.lock_recover();
            active.turn_started_at.is_some() || active.running_since_ms.is_some()
        });
        if running || is_working(&chat) {
            return Ok(Some("working"));
        }
        let shared = &self.shared;
        let orchestration = &chat.orchestration;
        if orchestration.has_running_delegated_task || !orchestration.active_child_ids.is_empty() {
            return Ok(Some("delegated work"));
        }
        if !shared.orchestration.agent_outbox(chat_id).is_empty() {
            return Ok(Some("undelivered results"));
        }
        if shared.permissions.lock_recover().has_pending(chat_id) {
            return Ok(Some("pending request"));
        }
        if !shared.queued_for_chat(chat_id).is_empty()
            || !shared.deps.idle_queue_list(chat_id)?.is_empty()
        {
            return Ok(Some("queued messages"));
        }
        if !shared.deps.tracker_list_live(chat_id).is_empty() {
            return Ok(Some("background tasks"));
        }
        Ok(None)
    }
}

#[cfg(test)]
#[path = "source_move_tests.rs"]
mod tests;
