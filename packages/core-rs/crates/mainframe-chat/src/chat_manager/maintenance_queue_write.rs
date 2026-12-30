//! The queued write guard checks admission and attempts the first nonblocking
//! write under the provider event lock and the chat's queue write gate.
//! Cancel, Send now and Stop use the same gate. A partial write leaves
//! cancellation uncertain until the full line is in the pipe.
//!
//! Admission reads only memory. A refused write is put back by
//! [`QueuedWriteGuard::released`] outside both locks, and only if the store
//! still holds the same Unconfirmed attempt.
use super::*;
use mainframe_adapter_api::adapter::{FirstWrite, InputQuiescence, QueuedWriteGuard};
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::sync::LockExt as _;
use std::collections::{HashMap, HashSet};
use std::sync::Weak;

/// The per-chat lock around a queued prompt's final check and its write. It
/// holds the check's whole admission state, so the check does no I/O.
#[derive(Debug, Default)]
pub(crate) struct QueueWriteGate {
    /// Dispatched rows a final check may still admit, as dispatched. A row
    /// leaves once its check settles it, or when Cancel, Stop or a failed
    /// dispatch takes it back.
    armed: HashMap<String, QueuedInput>,
    /// Rows whose line's first bytes the pipe accepted inside a final check.
    written: HashMap<String, (Option<String>, bool)>,
    /// Set while a Stop's pause holds the queue and the Stop may still fail.
    pub(super) stop: Option<super::maintenance_queue_stop::StopWindow>,
}

/// The queued prompt a chat waits to see echoed, and the dispatch attempt
/// that wrote it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct QueueEcho {
    pub(crate) uuid: String,
    pub(crate) attempt: Option<String>,
    pub(crate) task_result: bool,
}

impl QueueEcho {
    pub(crate) fn of(input: &QueuedInput) -> Self {
        let (uuid, attempt) = (input.uuid.clone(), input.attempt.clone());
        Self {
            uuid,
            attempt,
            task_result: input.task_result_title().is_some(),
        }
    }
}

impl QueueWriteGate {
    /// Whether this attempt started writing.
    pub(crate) fn was_written(&self, input: &QueuedInput) -> bool {
        input.delivery == DeliveryState::Unconfirmed
            && self
                .written
                .get(&input.uuid)
                .is_some_and(|(attempt, _)| attempt == &input.attempt)
    }
    pub(crate) fn write_completed(&self, input: &QueuedInput) -> bool {
        self.was_written(input)
            && self
                .written
                .get(&input.uuid)
                .is_some_and(|(_, complete)| *complete)
    }

    /// A fresh dispatch of `input`: any earlier admission is void, and a
    /// final check may admit it. State for rows no longer in flight
    /// (`in_flight`: the rows the store has Unconfirmed, when it could be
    /// read) is pruned.
    fn arm(&mut self, input: &QueuedInput, in_flight: Option<&HashSet<String>>) {
        if let Some(in_flight) = in_flight {
            self.written.retain(|uuid, _| in_flight.contains(uuid));
            self.armed.retain(|uuid, _| in_flight.contains(uuid));
        }
        self.written.remove(&input.uuid);
        self.armed.insert(input.uuid.clone(), input.clone());
    }
    /// Cancel, Stop or a failed dispatch took `uuid` back: no final check
    /// admits it. Whether one still could.
    pub(crate) fn disarm(&mut self, uuid: &str) -> bool {
        self.armed.remove(uuid).is_some()
    }
}

impl ChatShared {
    /// Runs `f` under the chat's [`QueueWriteGate`]. A final check waits for
    /// the gate while it holds the provider's event lock, so `f` must not
    /// touch storage.
    pub(crate) fn with_queue_write_gate<R>(
        &self,
        chat_id: &str,
        f: impl FnOnce(&mut QueueWriteGate) -> R,
    ) -> R {
        let gate = self
            .queue_write_gates
            .entry(chat_id.to_owned())
            .or_default()
            .clone();
        let mut gate = gate.lock_recover();
        #[cfg(test)]
        let _no_storage = crate::test_support::forbid_storage();
        f(&mut gate)
    }
}

struct QueueWriteGuard {
    manager: Option<Weak<ChatManager>>,
    chat_id: String,
    uuid: String,
    post: Weak<Mutex<ActiveChat>>,
    attempt: Option<String>,
    /// A prompt the check left unwritten: put back to Pending once the
    /// adapter released its lock, then drained again when `.1` is set.
    unwritten: Option<(QueuedInput, bool)>,
    task_result: bool,
}

impl QueuedWriteGuard for QueueWriteGuard {
    fn waits_only_for_turn(&self) -> bool {
        self.task_result
    }

    fn admit(&mut self, quiescence: InputQuiescence, write: &mut dyn FnMut() -> FirstWrite) {
        let Some(manager) = self.manager.as_ref().and_then(Weak::upgrade) else {
            return;
        };
        let (chat_id, uuid) = (self.chat_id.as_str(), self.uuid.as_str());
        let shared = &manager.shared;
        self.unwritten = shared.with_queue_write_gate(chat_id, |gate| {
            let Some(input) = gate.armed.get(uuid).cloned() else {
                info!(chat_id, uuid, "queued message gone before write");
                return None;
            };
            let paused = shared.queue_input_paused(chat_id, input.overtaking_uuid());
            if !paused
                && (input.steered
                    || quiescence == InputQuiescence::Quiet
                    || shared.release_forced(chat_id, uuid))
            {
                return match write() {
                    FirstWrite::Accepted => {
                        gate.armed.remove(uuid);
                        gate.written.insert(uuid.to_owned(), (input.attempt, false));
                        None
                    }
                    FirstWrite::Full => {
                        info!(chat_id, uuid, "queued message waits for stdin room");
                        None
                    }
                    FirstWrite::Failed => {
                        tracing::warn!(chat_id, uuid, "queued message write failed");
                        gate.armed.remove(uuid);
                        Some((input, false))
                    }
                };
            }
            info!(
                chat_id,
                uuid,
                ?quiescence,
                paused,
                "queued message returned before write"
            );
            gate.armed.remove(uuid);
            Some((input, !paused))
        });
    }

    fn released(&mut self) {
        let Some((input, drain)) = self.unwritten.take() else {
            return;
        };
        let Some(manager) = self.manager.as_ref().and_then(Weak::upgrade) else {
            return;
        };
        if manager.retain_unwritten(&self.chat_id, input) && drain {
            manager.shared.schedule_maintenance_drain(&self.chat_id);
        }
    }

    fn committed(&mut self) {
        let manager = self.manager.as_ref().and_then(Weak::upgrade);
        let Some(manager) = manager else { return };
        manager.shared.with_queue_write_gate(&self.chat_id, |gate| {
            if let Some((attempt, complete)) = gate.written.get_mut(&self.uuid)
                && attempt == &self.attempt
            {
                *complete = true;
            }
        });
        if let Some(post) = self.post.upgrade() {
            manager.set_working(&post, &now_iso8601());
        }
    }
}

impl ChatManager {
    /// Arms `input` and registers the guard for the adapter's write of it;
    /// `false` when the adapter writes without one.
    pub(super) fn guard_queue_write(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        session: &dyn AdapterSession,
        input: &QueuedInput,
    ) -> bool {
        // Read before the gate, which is never held over storage. A failed
        // read only skips pruning.
        let in_flight: Option<HashSet<String>> =
            self.shared.deps.idle_queue_list(chat_id).ok().map(|rows| {
                rows.into_iter()
                    .filter(|row| row.delivery == DeliveryState::Unconfirmed)
                    .map(|row| row.uuid)
                    .collect()
            });
        self.shared.with_queue_write_gate(chat_id, |gate| {
            gate.arm(input, in_flight.as_ref());
        });
        let guard = QueueWriteGuard {
            manager: self.shared.manager.get().cloned(),
            chat_id: chat_id.to_owned(),
            uuid: input.uuid.clone(),
            post: Arc::downgrade(post),
            attempt: input.attempt.clone(),
            unwritten: None,
            task_result: input.task_result_title().is_some(),
        };
        let guarded = session.guard_queued_write(input.uuid.clone(), Box::new(guard));
        if !guarded {
            self.shared
                .with_queue_write_gate(chat_id, |gate| gate.disarm(&input.uuid));
        }
        guarded
    }

    /// The dispatch of `uuid` failed: no final check may admit it later.
    pub(super) fn disarm_queue_write(&self, chat_id: &str, uuid: &str) {
        self.shared
            .with_queue_write_gate(chat_id, |gate| gate.disarm(uuid));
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

    /// Puts `input` back to Pending, unless its row moved on since this
    /// dispatch attempt (Rejected, edited, retried, settled or gone): then
    /// neither the row nor its echo or view changes. Whether the row was
    /// still this attempt's.
    fn retain_unwritten(&self, chat_id: &str, mut input: QueuedInput) -> bool {
        let uuid = input.uuid.clone();
        let echo = QueueEcho::of(&input);
        self.shared
            .active_queue_echoes
            .remove_if(chat_id, |_, expected| expected == &echo);
        input.set_delivery(DeliveryState::Pending);
        match self.shared.deps.idle_queue_put_back(chat_id, &input) {
            Ok(true) => {
                let mut refs = self.shared.queued_refs.lock_recover();
                if let Some(row) = refs
                    .iter_mut()
                    .find(|row| row.uuid == uuid && row.attempt == input.attempt)
                {
                    row.delivery = None;
                }
            }
            Ok(false) => {
                info!(chat_id, uuid, "queued message moved on; not put back");
                return false;
            }
            Err(error) => {
                tracing::warn!(chat_id, uuid, %error, "queued message put-back failed");
                let current = self.shared.deps.idle_queue_list(chat_id).is_ok_and(|rows| {
                    rows.iter().any(|row| {
                        row.uuid == uuid
                            && row.attempt == input.attempt
                            && row.delivery == DeliveryState::Unconfirmed
                    })
                });
                if !current {
                    return false;
                }
                self.shared.expose_uncertain_delivery(chat_id, Some(&uuid));
            }
        }
        self.notify_queue_changed(chat_id);
        true
    }
}

#[cfg(test)]
#[path = "maintenance_queue_write_tests.rs"]
mod tests;
