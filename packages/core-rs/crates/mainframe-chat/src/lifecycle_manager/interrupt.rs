use mainframe_types::adapter::InterruptOutcome;

use super::*;

impl ChatLifecycleManager {
    pub async fn interrupt_chat(&self, chat_id: &str) -> Result<InterruptOutcome, AdapterError> {
        let Some(cell) = self.get_active(chat_id) else {
            return Ok(InterruptOutcome::NothingToStop);
        };
        let (adapter, session) = {
            let active = cell.lock_recover();
            (active.chat.adapter_id.clone(), active.session.clone())
        };
        if adapter == "codex" {
            return self.interrupt_codex(chat_id, &cell, session).await;
        }
        if session.is_none() {
            return Ok(InterruptOutcome::NothingToStop);
        }
        self.interrupt_legacy(chat_id).await;
        Ok(InterruptOutcome::Stopped)
    }

    async fn interrupt_codex(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        session: Option<Arc<dyn mainframe_adapter_api::AdapterSession>>,
    ) -> Result<InterruptOutcome, AdapterError> {
        let Ok(_claim) = self.guards.lock_recover().interrupting.claim(chat_id) else {
            return Err(AdapterError::Message("Stop is already in progress".into()));
        };
        let outcome = if let Some(session) = session.as_ref().filter(|s| s.is_spawned()) {
            self.pause_interrupted_queue(chat_id, Some(session.as_ref()));
            session.interrupt_with_outcome().await?
        } else {
            InterruptOutcome::NothingToStop
        };
        match outcome {
            InterruptOutcome::NothingToStop => self.repair_idle_codex(chat_id, cell),
            InterruptOutcome::ForceStopped => {
                let mut chat = cell.lock_recover().chat.clone();
                self.mark_context_lost_if_needed(chat_id, &mut chat);
            }
            InterruptOutcome::Stopped => {}
        }
        Ok(outcome)
    }

    fn repair_idle_codex(&self, chat_id: &str, cell: &Arc<Mutex<ActiveChat>>) {
        use mainframe_adapter_api::adapter::InputQuiescence;

        let (chat, update) = {
            let guards = self.guards.lock_recover();
            if guards.sending.contains_key(chat_id) || guards.starting.contains_key(chat_id) {
                return;
            }
            let session = cell.lock_recover().session.clone();
            if session
                .as_ref()
                .is_some_and(|s| s.is_spawned() && s.turn_quiescence() != InputQuiescence::Quiet)
            {
                return;
            }
            let mut active = cell.lock_recover();
            if active.chat.process_state != Some(Some(ProcessState::Working)) {
                return;
            }
            let patch = ChatPatch {
                process_state: Some(Some(ProcessState::Idle)),
                ..Default::default()
            };
            let update = self.shared.prepare_live_update(chat_id, &patch);
            active.chat.process_state = patch.process_state;
            (active.chat.clone(), update)
        };
        self.shared.permissions.lock_recover().clear(chat_id);
        update.emit(chat, None);
        self.shared.clear_turn_running(chat_id);
        self.event_handler
            .notify_chat_surface(ChatSurfaceEvent::TurnFinished {
                chat_id: chat_id.to_owned(),
                stop_reason: crate::chat_surface::TurnStopReason::Completed,
            });
    }

    async fn interrupt_legacy(&self, chat_id: &str) {
        let Some(cell) = self.get_active(chat_id) else {
            return;
        };
        let session = {
            let guard = cell.lock_recover();
            if !guard.session.as_ref().is_some_and(|s| s.is_spawned()) {
                return;
            }
            guard.session.clone()
        };

        self.pause_interrupted_queue(chat_id, session.as_deref());

        let maintenance = self.shared.maintenance.active(chat_id)
            || session.as_ref().is_some_and(|s| !s.ready_for_input())
                && cell.lock_recover().chat.process_state != Some(Some(ProcessState::Working));
        {
            let mut perms = self.shared.permissions.lock_recover();
            perms.clear(chat_id);
            if !maintenance {
                perms.mark_interrupted(chat_id);
            }
        }

        // SIGINT causes the CLI to exit. Track the exit so sendMessage can wait.
        let claim = self.guards.lock_recover().interrupting.claim(chat_id);
        if let Ok(claim) = claim {
            let cell_poll = cell.clone();
            tokio::spawn(async move {
                let _claim = claim;
                let deadline = tokio::time::Instant::now() + Duration::from_millis(5000);
                loop {
                    let spawned = {
                        let g = cell_poll.lock_recover();
                        g.session.as_ref().is_some_and(|s| s.is_spawned())
                    };
                    if !spawned || tokio::time::Instant::now() >= deadline {
                        return;
                    }
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            });
        }

        if let Some(session) = session
            && let Err(err) = session.interrupt().await
        {
            warn!(error = ?err, chat_id, "interrupt failed");
        }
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
