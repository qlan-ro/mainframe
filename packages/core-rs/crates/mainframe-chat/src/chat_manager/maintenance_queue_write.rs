//! The chat's guard around the adapter's write of one queued prompt.
//!
//! Claude writes asynchronously, so an autonomous turn can start between the
//! drain's release and the write, or while the stdin pipe is full. The guard
//! does its storage bookkeeping first ([`QueuedWriteGuard::prepare`]); the
//! final check ([`QueuedWriteGuard::admit`]) runs immediately before the
//! prompt's first byte goes out. Unless the session is still quiet (or the
//! user chose Send now), the unwritten prompt goes back to Pending and the
//! drain runs again.
use super::*;
use mainframe_adapter_api::adapter::{InputQuiescence, QueuedWriteGuard};
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::sync::LockExt as _;
use std::sync::Weak;

struct QueueWriteGuard {
    manager: Option<Weak<ChatManager>>,
    chat_id: String,
    uuid: String,
    post: Weak<Mutex<ActiveChat>>,
    /// The stored row, once `prepare` found it unwritten.
    input: Option<QueuedInput>,
}

impl QueueWriteGuard {
    fn manager(&self) -> Option<Arc<ChatManager>> {
        self.manager.as_ref().and_then(Weak::upgrade)
    }
}

impl QueuedWriteGuard for QueueWriteGuard {
    fn prepare(&mut self) -> bool {
        let Some(manager) = self.manager() else {
            return false;
        };
        let Ok(inputs) = manager.shared.deps.idle_queue_list(&self.chat_id) else {
            return false;
        };
        let Some(input) = inputs
            .into_iter()
            .find(|input| input.uuid == self.uuid && input.delivery == DeliveryState::Unconfirmed)
        else {
            return false;
        };
        if manager.shared.queue_pauses.contains_key(&self.chat_id) {
            manager.retain_unwritten(&self.chat_id, input);
            return false;
        }
        self.input = Some(input);
        true
    }

    fn admit(&mut self, quiescence: InputQuiescence) -> bool {
        let Some(manager) = self.manager() else {
            return false;
        };
        let (chat_id, uuid) = (&self.chat_id, &self.uuid);
        let paused = manager.shared.queue_pauses.contains_key(chat_id);
        if !paused
            && (quiescence == InputQuiescence::Quiet
                || manager.shared.release_forced(chat_id, uuid))
        {
            return true;
        }
        info!(
            chat_id,
            uuid,
            ?quiescence,
            paused,
            "queued message returned before write"
        );
        if let Some(input) = self.input.take() {
            manager.retain_unwritten(chat_id, input);
        }
        if !paused {
            manager.shared.schedule_maintenance_drain(chat_id);
        }
        false
    }

    fn committed(&mut self) {
        if let (Some(manager), Some(post)) = (self.manager(), self.post.upgrade()) {
            manager.set_working(&post, &now_iso8601());
        }
    }
}

impl ChatManager {
    /// Registers the guard for the adapter's write of `input`; `false` when
    /// the adapter writes without one.
    pub(super) fn guard_queue_write(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        session: &dyn AdapterSession,
        input: &QueuedInput,
    ) -> bool {
        let guard = QueueWriteGuard {
            manager: self.shared.manager.get().cloned(),
            chat_id: chat_id.to_owned(),
            uuid: input.uuid.clone(),
            post: Arc::downgrade(post),
            input: None,
        };
        session.guard_queued_write(input.uuid.clone(), Box::new(guard))
    }

    /// Whether the write guard kept `uuid` unwritten (a pause, or work that
    /// started before the write), leaving it Pending.
    pub(super) fn queued_write_was_retained(
        &self,
        chat_id: &str,
        uuid: &str,
    ) -> Result<bool, SendError> {
        Ok(self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .iter()
            .any(|row| row.uuid == uuid && row.delivery == DeliveryState::Pending))
    }

    fn retain_unwritten(&self, chat_id: &str, mut input: QueuedInput) {
        let uuid = input.uuid.clone();
        self.shared
            .active_queue_echoes
            .remove_if(chat_id, |_, expected| expected == &uuid);
        input.set_delivery(DeliveryState::Pending);
        if !self
            .shared
            .deps
            .idle_queue_replace(chat_id, &uuid, &input)
            .is_ok_and(|updated| updated)
        {
            self.shared.expose_uncertain_delivery(chat_id, Some(&uuid));
        } else if let Some(row) = self
            .shared
            .queued_refs
            .lock_recover()
            .iter_mut()
            .find(|row| row.uuid == uuid)
        {
            row.delivery = None;
        }
        self.notify_queue_changed(chat_id);
    }
}
