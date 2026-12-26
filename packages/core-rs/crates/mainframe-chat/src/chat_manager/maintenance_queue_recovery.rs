use super::maintenance_queue_write::QueueEcho;
use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::sync::LockExt as _;

impl ChatShared {
    pub(crate) fn schedule_maintenance_drain(&self, chat_id: &str) {
        let Some(manager) = self.manager.get().and_then(|m| m.upgrade()) else {
            return;
        };
        let chat_id = chat_id.to_owned();
        tokio::spawn(async move {
            if let Err(error) = manager.drain_scheduled_queue(&chat_id).await {
                tracing::warn!(chat_id, "maintenance queue delivery failed");
                manager.emit(DaemonEvent::Error {
                    chat_id: Some(chat_id),
                    error: error.to_string(),
                });
            }
        });
    }
}

impl ChatManager {
    pub(super) fn begin_queue_turn(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        input: &mut QueuedInput,
    ) -> Result<bool, SendError> {
        if !self.may_dispatch(chat_id, input) {
            return Ok(false);
        }
        if input.task_result_title().is_none() {
            self.mark_turn_accepted(post, chat_id)?;
            return self.persist_queue_attempt(chat_id, input);
        }
        if !self.claim_task_result(chat_id, input)? {
            return Ok(false);
        }
        if let Err(error) = self.mark_turn_accepted(post, chat_id) {
            input.set_delivery(DeliveryState::Pending);
            self.shared.deps.idle_queue_put_back(chat_id, input)?;
            return Err(error);
        }
        Ok(true)
    }

    fn persist_queue_attempt(
        &self,
        chat_id: &str,
        input: &mut QueuedInput,
    ) -> Result<bool, SendError> {
        input.attempt = Some(nanoid::nanoid!());
        input.set_delivery(DeliveryState::Unconfirmed);
        if !self
            .shared
            .deps
            .idle_queue_replace(chat_id, &input.uuid, input)?
        {
            return Ok(false);
        }
        if let Some(row) = self
            .shared
            .queued_refs
            .lock_recover()
            .iter_mut()
            .find(|row| row.uuid == input.uuid)
        {
            row.attempt.clone_from(&input.attempt);
        }
        Ok(true)
    }

    pub(super) fn handle_failed_queue_write(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        input: &mut QueuedInput,
        prior: super::send::delivery::PriorState,
        error: AdapterError,
    ) -> Result<(), SendError> {
        session.clear_queued_write_guard(&input.uuid);
        self.disarm_queue_write(chat_id, &input.uuid);
        self.shared
            .active_queue_echoes
            .remove_if(chat_id, |_, echo| echo.uuid == input.uuid);
        if self.queued_write_was_retained(chat_id, &input.uuid)? {
            return Ok(());
        }
        self.retain_failed_delivery(chat_id, post, input, prior, &error)?;
        Err(error.into())
    }

    pub(super) fn retain_failed_delivery(
        &self,
        chat_id: &str,
        post: &Arc<Mutex<ActiveChat>>,
        input: &mut QueuedInput,
        prior: super::send::delivery::PriorState,
        error: &AdapterError,
    ) -> Result<(), SendError> {
        if matches!(
            error,
            AdapterError::DeliveryRejected(_)
                | AdapterError::NotSpawned(_)
                | AdapterError::StdinFull(_)
        ) {
            input.set_delivery(DeliveryState::Rejected);
            self.shared.deps.idle_queue_put(chat_id, input)?;
        }
        self.roll_back_refused_turn(post, chat_id, &input.message, prior, error);
        self.shared
            .messages
            .lock_recover()
            .append(chat_id, input.message.clone());
        let label = self.shared.queued_contexts.delivery_label(chat_id, input);
        for queued in self
            .shared
            .queued_refs
            .lock_recover()
            .iter_mut()
            .filter(|r| r.uuid == input.uuid)
        {
            queued.attempt.clone_from(&input.attempt);
            queued.delivery.clone_from(&label);
        }
        self.notify_queue_changed(chat_id);
        if input.task_result_title().is_some() {
            self.emit_chat_updated(chat_id);
            self.shared.schedule_maintenance_drain(chat_id);
        }
        self.event_handler.emit_display(chat_id);
        Ok(())
    }
}

impl ChatShared {
    pub(crate) fn expose_uncertain_delivery(&self, chat_id: &str, uuid: Option<&str>) -> bool {
        let Ok(inputs) = self.deps.idle_queue_list(chat_id) else {
            return false;
        };
        let mut changed = false;
        let mut refs = self.queued_refs.lock_recover();
        for input in inputs {
            if input.delivery != DeliveryState::Unconfirmed
                || uuid.is_some_and(|id| id != input.uuid)
            {
                continue;
            }
            if let Some(row) = refs
                .iter_mut()
                .find(|row| row.uuid == input.uuid && row.attempt == input.attempt)
            {
                let label = input.delivery.recovery_label();
                changed |= row.delivery != label;
                row.delivery = label;
            }
        }
        changed
    }

    pub(super) fn schedule_queue_echo_timeout(&self, chat_id: &str, echo: QueueEcho) {
        let Some(manager) = self.manager.get().and_then(|m| m.upgrade()) else {
            return;
        };
        let manager = Arc::downgrade(&manager);
        let chat_id = chat_id.to_owned();
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(30);
        tokio::spawn(async move {
            tokio::time::sleep_until(deadline).await;
            if let Some(manager) = manager.upgrade() {
                manager.handle_queue_echo_timeout(&chat_id, &echo);
            }
        });
    }
}

impl ChatManager {
    fn handle_queue_echo_timeout(&self, chat_id: &str, echo: &QueueEcho) {
        let uuid = echo.uuid.as_str();
        if self.shared.expose_uncertain_delivery(chat_id, Some(uuid)) {
            self.notify_queue_changed(chat_id);
        }
        if !echo.task_result
            || !self
                .shared
                .active_queue_echoes
                .get(chat_id)
                .is_some_and(|active| *active == *echo)
        {
            return;
        }
        let Ok(queue) = self.shared.deps.idle_queue_list(chat_id) else {
            self.shared
                .schedule_queue_echo_timeout(chat_id, echo.clone());
            return;
        };
        let system_result = queue.iter().any(|input| {
            input.uuid == uuid
                && input.delivery == DeliveryState::Unconfirmed
                && input.attempt == echo.attempt
        });
        if system_result
            && self
                .shared
                .active_queue_echoes
                .remove_if(chat_id, |_, active| active == echo)
                .is_some()
        {
            self.emit_chat_updated(chat_id);
            self.shared.schedule_maintenance_drain(chat_id);
        }
    }

    pub(super) async fn wait_for_queue_interrupt(
        &self,
        chat_id: &str,
        deadline: tokio::time::Instant,
    ) -> Result<(), SendError> {
        tokio::time::timeout_at(deadline, self.lifecycle.wait_for_interrupt(chat_id))
            .await
            .map_err(|_| {
                self.pause_failed_drain(chat_id);
                queue_wait_expired()
            })
    }

    pub(super) async fn wait_for_queue_readiness(
        &self,
        chat_id: &str,
        deadline: tokio::time::Instant,
        settle: Option<std::time::Duration>,
    ) -> Result<(), SendError> {
        if let Some(settle) = settle {
            // A provider settling a possible follow-up turn bounds this itself.
            tokio::time::sleep(settle).await;
            return Ok(());
        }
        if tokio::time::Instant::now() >= deadline {
            self.pause_failed_drain(chat_id);
            return Err(queue_wait_expired());
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        Ok(())
    }

    pub(super) fn pause_failed_drain(&self, chat_id: &str) {
        if self
            .shared
            .pause_maintenance_queue(chat_id, "Provider unavailable")
        {
            self.notify_queue_changed(chat_id);
        }
    }
}

fn queue_wait_expired() -> SendError {
    AdapterError::Unavailable(
        "Provider readiness timed out. Prompts remain queued; retry after checking provider state.",
    )
    .into()
}

#[cfg(test)]
#[path = "maintenance_queue_recovery_tests.rs"]
mod tests;
