//! Chats that stay readable and take no input: the source of a session that
//! moved to another worker, a chat on its way to another member, and a removed
//! bot's conversations.
use super::*;
use mainframe_types::sync::LockExt as _;
use tokio::sync::OwnedMutexGuard;

/// Holds the input locks of a chat and of its side chat, which stops with it.
#[derive(Debug)]
pub struct MoveGuard {
    _chat: OwnedMutexGuard<()>,
    _side_chat: Option<OwnedMutexGuard<()>>,
}

impl ChatManager {
    /// Holds `chat_id`'s input lock, and its side chat's, while both are idle. Every
    /// send, queued input and task result waits on the returned guard; once
    /// `session_moves::commit` records the move, each refuses for good.
    pub async fn lock_idle_for_move(&self, chat_id: &str) -> Result<MoveGuard, SendError> {
        let key = format!("maintenance:{chat_id}");
        let chat = self.handoff_locks.acquire(&key).await;
        let lock = self.handoff_locks.get(&key);
        self.shared.maintenance.begin_move(chat_id, &lock);
        // No side chat opens from here on, so this finds the one to hold.
        let guard = self.with_side_chat(chat_id, chat).await;
        if let Some(reason) = self.move_blocker(chat_id)? {
            let message = format!("This session is not idle ({reason}). Move it once it is.");
            return Err(AdapterError::DeliveryRejected(message).into());
        }
        Ok(guard)
    }

    /// Waits for the input locks of `chat_id` and its side chat whatever they are
    /// doing, for a source that already moved.
    pub async fn lock_moved_source(&self, chat_id: &str) -> MoveGuard {
        let key = format!("maintenance:{chat_id}");
        let chat = self.handoff_locks.acquire(&key).await;
        self.with_side_chat(chat_id, chat).await
    }

    async fn with_side_chat(&self, chat_id: &str, chat: OwnedMutexGuard<()>) -> MoveGuard {
        let side_chat = match self.side_chat_of(chat_id) {
            Some(id) => {
                let key = format!("maintenance:{id}");
                Some(self.handoff_locks.acquire(&key).await)
            }
            None => None,
        };
        MoveGuard {
            _chat: chat,
            _side_chat: side_chat,
        }
    }

    /// Ends the provider session of a chat that moved, and its side chat's: its
    /// agent's timers live there and would start turns on the original. Its launch processes and
    /// tunnels end too, unless another chat runs in that directory. `held` is
    /// the chat's input lock. A session that will not stop keeps its handle, so a later
    /// call tries again.
    pub async fn stop_moved_source(&self, chat_id: &str, held: &MoveGuard) {
        self.reread_move(chat_id);
        self.stop_resting_source(chat_id, held).await;
        self.lifecycle.release_moved_scope(chat_id).await;
    }

    /// [`Self::stop_moved_source`] for a chat that may still come back: its copy
    /// is on its way to another member.
    pub async fn stop_resting_source(&self, chat_id: &str, _held: &MoveGuard) {
        let side_chat_id = self.side_chat_of(chat_id);
        for id in side_chat_id.as_deref().into_iter().chain([chat_id]) {
            self.end_agent_calls(id).await;
            if let Err(error) = self.lifecycle.stop_with_tasks(id).await {
                tracing::warn!(chat_id = id, %error, "the session of a moved chat did not stop");
            }
        }
    }

    pub fn side_chat_of(&self, chat_id: &str) -> Option<String> {
        self.shared.chat_or_db(chat_id)?.side_chat_id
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

    /// Why the chat takes no more input. A side chat goes where its parent goes.
    fn read_only_of(&self, chat_id: &str) -> Result<Option<ReadOnly>, SendError> {
        if let Some(reason) = self.shared.deps.read_only(chat_id)? {
            return Ok(Some(reason));
        }
        let side_chat = self.try_get_chat(chat_id)?.filter(is_side_chat);
        let Some(parent_id) = side_chat.and_then(|chat| chat.parent_chat_id.flatten()) else {
            return Ok(None);
        };
        let parent = self.shared.deps.read_only(&parent_id)?;
        Ok(parent.filter(|reason| !matches!(reason, ReadOnly::Removed(_))))
    }

    pub fn refuse_if_read_only(&self, chat_id: &str) -> Result<(), SendError> {
        let message = match self.read_only_of(chat_id)? {
            None => return Ok(()),
            Some(ReadOnly::Moved) => {
                "This session moved to another worker. Continue it there.".to_owned()
            }
            Some(ReadOnly::HandingOver) => {
                "This session is on its way to a teammate, who has its latest state. Take it back to continue here."
                    .to_owned()
            }
            Some(ReadOnly::Removed(bot)) => {
                format!("{bot} was removed. You can still read this chat.")
            }
        };
        Err(AdapterError::DeliveryRejected(message).into())
    }

    /// Pauses the queue of a chat that takes no more input, so what waits in
    /// it can still be copied or removed. True when it did.
    pub(super) fn pause_if_read_only(&self, chat_id: &str) -> Result<bool, SendError> {
        let reason = match self.read_only_of(chat_id)? {
            None => return Ok(false),
            Some(ReadOnly::Moved) => "This session moved".to_owned(),
            Some(ReadOnly::HandingOver) => "This session is on its way to a teammate".to_owned(),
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
        let Some(chat) = self.try_get_chat(chat_id)? else {
            let missing = format!("Session {chat_id} not found");
            return Err(AdapterError::DeliveryRejected(missing).into());
        };
        if let Some(work) = self.shared.open_work(&chat)? {
            return Ok(Some(work));
        }
        let Some(side_chat_id) = &chat.side_chat_id else {
            return Ok(None);
        };
        let side_chat = self.try_get_chat(side_chat_id)?;
        let works = side_chat
            .map(|side| self.shared.open_work(&side))
            .transpose()?;
        Ok(works.flatten().map(|_| "work in its side chat"))
    }
}

#[cfg(test)]
#[path = "source_move_tests.rs"]
mod tests;
