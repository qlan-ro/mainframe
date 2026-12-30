//! A Stop holds the chat's queue while it stops the turn. A Stop that fails
//! gives the queue back as it found it.
use super::maintenance_queue_pause::SetAsideOverrides;
use super::maintenance_queue_write::QueueWriteGate;
use super::*;
use std::collections::HashSet;

/// What a Stop holds while it stops the turn.
pub(super) enum StopHold {
    /// A turn queue, paused.
    Paused(StopPause),
    /// The uuids of the input queued in the app before the Stop, parked
    /// rows aside, which is cancelled only once the turn stopped.
    Listed(HashSet<String>),
}

/// Pauses kept out by the pause of a Stop that may still fail.
#[derive(Debug, Default)]
pub(super) struct StopWindow {
    /// The first of them, which applies if the Stop fails.
    kept_out: Option<String>,
}

/// The queue as a Stop found it.
#[derive(Default)]
struct FoundQueue {
    reason: Option<String>,
    overrides: SetAsideOverrides,
}

/// A Stop's pause of a turn queue. Dropped, it stays; only
/// [`ChatManager::give_back_queue`] puts back what it replaced.
pub(super) struct StopPause {
    shared: Arc<ChatShared>,
    chat_id: String,
    found: FoundQueue,
    /// Whether the stored pause could be read, so the Stop knows what it found.
    known: bool,
}

impl StopPause {
    fn open(shared: &Arc<ChatShared>, chat_id: &str, known: bool) -> Self {
        let found = shared.with_queue_write_gate(chat_id, |gate| {
            gate.stop = Some(StopWindow::default());
            let reason = shared
                .queue_pauses
                .insert(chat_id.to_owned(), "Stopped".into());
            FoundQueue {
                reason,
                overrides: shared.set_aside_pause_overrides(chat_id),
            }
        });
        Self {
            shared: Arc::clone(shared),
            chat_id: chat_id.to_owned(),
            found,
            known,
        }
    }

    /// Ends the Stop's pause as [`ChatShared::put_back_queue`] does.
    fn put_back(&mut self) -> Option<String> {
        let (shared, chat_id) = (&self.shared, self.chat_id.as_str());
        let found = std::mem::take(&mut self.found);
        shared.with_queue_write_gate(chat_id, |gate| {
            let kept_out = gate.stop.take().and_then(|window| window.kept_out);
            shared.put_back_queue(chat_id, found, kept_out)
        })
    }
}

impl Drop for StopPause {
    /// The pause stays, so Send now and retries begun before it no longer apply.
    fn drop(&mut self) {
        let (shared, chat_id) = (&self.shared, self.chat_id.as_str());
        shared.with_queue_write_gate(chat_id, |gate| {
            if gate.stop.take().is_some() {
                shared.drop_forced_release(chat_id);
                shared.count_pause(chat_id);
            }
        });
    }
}

/// A Stop on its way to the chat ([`ChatManager::pending_stop`]). While one
/// lives, none of the chat's queued input goes out, so a turn that ends on
/// its own meanwhile releases nothing the Stop takes back.
pub struct PendingStop {
    shared: Arc<ChatShared>,
    chat_id: String,
}

impl ChatManager {
    pub fn pending_stop(&self, chat_id: &str) -> PendingStop {
        // Under the write gate, so a final check either wrote before it or sees it.
        self.shared.with_queue_write_gate(chat_id, |_| {
            *self
                .shared
                .pending_stops
                .entry(chat_id.to_owned())
                .or_default() += 1;
        });
        PendingStop {
            shared: Arc::clone(&self.shared),
            chat_id: chat_id.to_owned(),
        }
    }
}

impl Drop for PendingStop {
    fn drop(&mut self) {
        let (shared, chat_id) = (&self.shared, self.chat_id.as_str());
        shared.with_queue_write_gate(chat_id, |_| {
            shared.pending_stops.remove_if_mut(chat_id, |_, count| {
                *count -= 1;
                *count == 0
            });
        });
        if !shared.queue_input_paused(chat_id, None) && !shared.queued_for_chat(chat_id).is_empty()
        {
            shared.schedule_maintenance_drain(chat_id);
        }
    }
}

impl QueueWriteGate {
    pub(super) fn keep_out(&mut self, reason: &str) {
        if let Some(window) = &mut self.stop {
            window.kept_out.get_or_insert_with(|| reason.to_owned());
        }
    }
}

impl ChatShared {
    /// An interrupt's own pause. A Stop's pause stands in for it, and a Stop
    /// that fails gives back both.
    pub(crate) fn pause_for_interrupt(&self, chat_id: &str) -> bool {
        let stopping = self.with_queue_write_gate(chat_id, |gate| gate.stop.is_some());
        !stopping && self.pause_maintenance_queue(chat_id, "Interrupted")
    }

    /// Puts back the pause and overrides a failed Stop found. With no pause
    /// found, the pause the Stop kept out applies instead: its reason is
    /// returned, for the store.
    fn put_back_queue(
        &self,
        chat_id: &str,
        found: FoundQueue,
        kept_out: Option<String>,
    ) -> Option<String> {
        if let Some(reason) = found.reason {
            self.queue_pauses.insert(chat_id.to_owned(), reason);
        } else if let Some(reason) = kept_out {
            self.drop_forced_release(chat_id);
            self.drop_pause_overrides(chat_id);
            self.queue_pauses.insert(chat_id.to_owned(), reason.clone());
            return Some(reason);
        } else {
            self.queue_pauses.remove(chat_id);
        }
        self.put_back_pause_overrides(chat_id, found.overrides);
        None
    }
}

impl ChatManager {
    /// Callers hold `queue-control`.
    pub(super) fn hold_queue_for_stop(&self, chat_id: &str) -> Result<StopHold, SendError> {
        let chat = self.get_chat(chat_id);
        if chat.is_some_and(|chat| self.shared.holds_turn_queue(&chat.adapter_id)) {
            return self.pause_for_stop(chat_id).map(StopHold::Paused);
        }
        let queued = self.shared.deps.idle_queue_list(chat_id)?;
        let unparked = queued.into_iter().filter(|input| !input.parked);
        Ok(StopHold::Listed(unparked.map(|input| input.uuid).collect()))
    }

    /// Keeps what a Stop held once its turn stopped, and gives it back if the
    /// turn goes on. Callers hold `queue-control`.
    pub(super) async fn settle_stop(&self, chat_id: &str, hold: StopHold, stopped: bool) {
        match hold {
            StopHold::Paused(pause) if !stopped => self.give_back_queue(pause),
            StopHold::Listed(listed) if stopped => {
                let Err(error) = self.cancel_maintenance_queue(chat_id, &listed).await else {
                    return;
                };
                self.shared.report_storage_error(Some(chat_id), &error);
                if self.shared.pause_maintenance_queue(chat_id, "Stopped") {
                    self.notify_queue_changed(chat_id);
                }
            }
            StopHold::Paused(_) | StopHold::Listed(_) => {}
        }
    }

    /// A Stop whose pause cannot be saved changes nothing and stops nothing.
    fn pause_for_stop(&self, chat_id: &str) -> Result<StopPause, SendError> {
        let known = self.shared.restore_queue_pause(chat_id).is_ok();
        let pause = StopPause::open(&self.shared, chat_id, known);
        if let Err(error) = self
            .shared
            .deps
            .idle_queue_set_pause(chat_id, Some("Stopped"))
        {
            tracing::warn!(chat_id, %error, "queue pause save failed");
            self.end_stop_pause(pause, None);
            return Err(error.into());
        }
        self.notify_queue_changed(chat_id);
        Ok(pause)
    }

    /// A failed Stop leaves its turn running, so its pause would only stall
    /// what waits behind that turn. The store goes back first; while it
    /// cannot, or never told the Stop what it held, the Stop's pause stays.
    fn give_back_queue(&self, pause: StopPause) {
        let chat_id = pause.chat_id.clone();
        if !pause.known {
            tracing::warn!(
                chat_id,
                "a failed Stop's queue pause stays: the stored one was unread"
            );
            return;
        }
        let kept_out = self.shared.with_queue_write_gate(&chat_id, |gate| {
            gate.stop
                .as_ref()
                .and_then(|window| window.kept_out.clone())
        });
        let found = &pause.found;
        let saved = found.reason.clone().or(kept_out);
        if let Err(error) = self
            .shared
            .deps
            .idle_queue_set_pause(&chat_id, saved.as_deref())
        {
            tracing::warn!(chat_id, %error, "a failed Stop's queue pause stays");
            return;
        }
        if found.reason.is_some()
            && found.overrides.admits_results
            && let Err(error) = self.shared.deps.idle_queue_admit_results(&chat_id)
        {
            tracing::warn!(chat_id, %error, "queue pause admit not saved");
        }
        self.end_stop_pause(pause, saved);
    }

    /// `saved` is the pause the store now holds for the chat.
    fn end_stop_pause(&self, mut pause: StopPause, saved: Option<String>) {
        let chat_id = pause.chat_id.clone();
        let kept_out = pause
            .put_back()
            .filter(|reason| saved.as_ref() != Some(reason));
        if let Some(reason) = kept_out
            && let Err(error) = self
                .shared
                .deps
                .idle_queue_set_pause(&chat_id, Some(&reason))
        {
            self.shared.report_storage_error(Some(&chat_id), &error);
        }
        self.notify_queue_changed(&chat_id);
        if !self.shared.queue_pauses.contains_key(&chat_id)
            && !self.shared.queued_for_chat(&chat_id).is_empty()
        {
            self.shared.schedule_maintenance_drain(&chat_id);
        }
    }
}

#[cfg(test)]
#[path = "maintenance_queue_stop_tests.rs"]
mod tests;
