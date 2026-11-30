use mainframe_types::adapter::InterruptOutcome;

use super::*;

impl ChatLifecycleManager {
    pub async fn interrupt_chat(&self, chat_id: &str) -> Result<InterruptOutcome, AdapterError> {
        let Some(cell) = self.get_active(chat_id) else {
            return Ok(InterruptOutcome::NothingToStop);
        };
        let maintenance = self.shared.maintenance.active(chat_id);
        let (session, started) = {
            let guard = cell.lock_recover();
            let Some(session) = guard
                .session
                .as_ref()
                .filter(|s| s.is_spawned() || s.is_closing())
            else {
                return Ok(InterruptOutcome::NothingToStop);
            };
            if !maintenance && !working(&guard) {
                return Ok(InterruptOutcome::NothingToStop);
            }
            (session.clone(), guard.running_since_ms)
        };
        let Ok(_claim) = self.guards.lock_recover().interrupting.claim(chat_id) else {
            return Ok(InterruptOutcome::NothingToStop);
        };
        self.pause_interrupted_queue(chat_id, Some(session.as_ref()));
        self.shared.permissions.lock_recover().clear(chat_id);

        let mut outcome = session.interrupt_with_outcome().await?;
        if !maintenance && outcome == InterruptOutcome::Stopped {
            outcome = self.confirm_turn_ended(&cell, &session, started).await?;
        }
        if outcome == InterruptOutcome::ForceStopped {
            let mut chat = cell.lock_recover().chat.clone();
            self.mark_context_lost_if_needed(chat_id, &mut chat);
        }
        Ok(outcome)
    }

    async fn confirm_turn_ended(
        &self,
        cell: &Mutex<ActiveChat>,
        session: &Arc<dyn mainframe_adapter_api::AdapterSession>,
        started: Option<i64>,
    ) -> Result<InterruptOutcome, AdapterError> {
        let ended = || {
            let guard = cell.lock_recover();
            !working(&guard)
                || guard.running_since_ms != started
                || !guard
                    .session
                    .as_ref()
                    .is_some_and(|current| Arc::ptr_eq(current, session))
        };
        if tokio::time::timeout(Duration::from_secs(5), wait_for_end(&ended))
            .await
            .is_ok()
            || ended()
        {
            return Ok(InterruptOutcome::Stopped);
        }
        session.kill().await?;
        tokio::time::timeout(Duration::from_secs(3), wait_for_end(&ended))
            .await
            .map_err(|_| AdapterError::Message("Turn termination was not confirmed".into()))?;
        Ok(InterruptOutcome::ForceStopped)
    }

    fn pause_interrupted_queue(
        &self,
        chat_id: &str,
        session: Option<&dyn mainframe_adapter_api::AdapterSession>,
    ) {
        if session.is_some_and(|s| crate::chat_manager::shared::holds_turn_queue(s.adapter_id()))
            && self.shared.pause_maintenance_queue(chat_id, "Interrupted")
        {
            self.event_handler
                .notify_chat_surface(ChatSurfaceEvent::QueueChanged {
                    chat_id: chat_id.to_owned(),
                    refs: self.shared.queued_for_chat(chat_id),
                });
        }
    }
}

fn working(active: &ActiveChat) -> bool {
    matches!(active.chat.process_state, Some(Some(ProcessState::Working)))
}

async fn wait_for_end(ended: impl Fn() -> bool) {
    while !ended() {
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}
