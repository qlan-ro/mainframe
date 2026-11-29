//! The chat's guard around the adapter's write of one queued prompt.
//!
//! Claude and Codex write asynchronously, so an autonomous turn, a Stop, a
//! Cancel or Send now can come between the drain's release and the write.
//! The guard's final check ([`QueuedWriteGuard::admit`]) and the line's first
//! nonblocking write are one step: the adapter runs it under the lock its
//! provider events take, and the guard takes the chat's [`QueueWriteGate`],
//! which Cancel, Send now and Stop take for their own changes. Inside it the
//! guard checks that the row still exists unwritten, that the queue is not
//! paused, and that the provider is quiet (or the user chose Send now), then
//! makes the attempt. Only bytes the pipe accepted mark the row written, so a
//! Cancel after that step reports it already sent. A pipe with no room
//! records nothing and the writer runs the step again once there is room; a
//! failed write, like a refused check, puts the prompt back to Pending.
//!
//! Two limits remain (see `QueuedWriteGuard`): a turn the provider started
//! but has not reported yet, and the rest of a line the pipe took only in
//! part.
use super::*;
use mainframe_adapter_api::adapter::{FirstWrite, InputQuiescence, QueuedWriteGuard};
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::sync::LockExt as _;
use std::collections::HashSet;
use std::sync::Weak;

/// The per-chat lock around a queued prompt's final check and its write.
#[derive(Debug, Default)]
pub(crate) struct QueueWriteGate {
    /// Rows whose line's first bytes the pipe accepted inside a final
    /// check. Pruned to rows still in flight at each admission.
    written: HashSet<String>,
}

impl QueueWriteGate {
    /// Whether `input`'s line went out: admitted, and not settled since.
    pub(crate) fn was_written(&self, input: &QueuedInput) -> bool {
        input.delivery == DeliveryState::Unconfirmed && self.written.contains(&input.uuid)
    }
    /// The pipe accepted `uuid`'s first bytes. Rows no longer in flight are
    /// pruned.
    fn record_written(&mut self, uuid: &str, inputs: &[QueuedInput]) {
        self.written.retain(|written| {
            inputs
                .iter()
                .any(|row| &row.uuid == written && row.delivery == DeliveryState::Unconfirmed)
        });
        self.written.insert(uuid.to_owned());
    }
    /// A fresh dispatch of `uuid`: any earlier admission is void.
    pub(crate) fn forget(&mut self, uuid: &str) {
        self.written.remove(uuid);
    }
}

impl ChatShared {
    /// The chat's [`QueueWriteGate`].
    pub(crate) fn queue_write_gate(&self, chat_id: &str) -> Arc<Mutex<QueueWriteGate>> {
        self.queue_write_gates
            .entry(chat_id.to_owned())
            .or_default()
            .clone()
    }
}

struct QueueWriteGuard {
    manager: Option<Weak<ChatManager>>,
    chat_id: String,
    uuid: String,
    post: Weak<Mutex<ActiveChat>>,
}

impl QueuedWriteGuard for QueueWriteGuard {
    fn admit(&mut self, quiescence: InputQuiescence, write: &mut dyn FnMut() -> FirstWrite) {
        let Some(manager) = self.manager.as_ref().and_then(Weak::upgrade) else {
            return;
        };
        let (chat_id, uuid) = (self.chat_id.as_str(), self.uuid.as_str());
        let gate = manager.shared.queue_write_gate(chat_id);
        let mut gate = gate.lock_recover();
        let Ok(inputs) = manager.shared.deps.idle_queue_list(chat_id) else {
            return;
        };
        let Some(input) = inputs
            .iter()
            .find(|input| input.uuid == uuid && input.delivery == DeliveryState::Unconfirmed)
        else {
            info!(chat_id, uuid, "queued message gone before write");
            return;
        };
        let paused = manager.shared.queue_pauses.contains_key(chat_id);
        if !paused
            && (quiescence == InputQuiescence::Quiet
                || manager.shared.release_forced(chat_id, uuid))
        {
            match write() {
                FirstWrite::Accepted => gate.record_written(uuid, &inputs),
                FirstWrite::Full => info!(chat_id, uuid, "queued message waits for stdin room"),
                FirstWrite::Failed => {
                    tracing::warn!(chat_id, uuid, "queued message write failed");
                    manager.retain_unwritten(chat_id, input.clone());
                }
            }
            return;
        }
        info!(
            chat_id,
            uuid,
            ?quiescence,
            paused,
            "queued message returned before write"
        );
        manager.retain_unwritten(chat_id, input.clone());
        drop(gate);
        if !paused {
            manager.shared.schedule_maintenance_drain(chat_id);
        }
    }

    fn committed(&mut self) {
        let manager = self.manager.as_ref().and_then(Weak::upgrade);
        if let (Some(manager), Some(post)) = (manager, self.post.upgrade()) {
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
        self.shared
            .queue_write_gate(chat_id)
            .lock_recover()
            .forget(&input.uuid);
        let guard = QueueWriteGuard {
            manager: self.shared.manager.get().cloned(),
            chat_id: chat_id.to_owned(),
            uuid: input.uuid.clone(),
            post: Arc::downgrade(post),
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

#[cfg(test)]
#[path = "maintenance_queue_write_tests.rs"]
mod tests;
