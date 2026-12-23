use mainframe_types::adapter::{ControlRequest, InterruptOutcome};

use super::*;
use crate::permission_manager::Withdrawal;

/// What a Stop ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StopScope {
    /// The turn and every task the chat runs.
    Everything,
    /// The turn and the tasks it waits on: work running apart from it goes on.
    Turn,
}

impl ChatLifecycleManager {
    pub async fn interrupt_chat(&self, chat_id: &str) -> Result<InterruptOutcome, AdapterError> {
        self.interrupt_scoped(chat_id, StopScope::Everything).await
    }

    pub(crate) async fn interrupt_scoped(
        &self,
        chat_id: &str,
        scope: StopScope,
    ) -> Result<InterruptOutcome, AdapterError> {
        let Some(cell) = self.get_active(chat_id) else {
            return Ok(InterruptOutcome::NothingToStop);
        };
        let (adapter, session) = {
            let active = cell.lock_recover();
            (active.chat.adapter_id.clone(), active.session.clone())
        };
        let Some(session) = session.filter(|s| s.is_spawned()) else {
            self.repair_stale_working(chat_id, &cell);
            return Ok(InterruptOutcome::NothingToStop);
        };
        if adapter == "codex" {
            return self.interrupt_codex(chat_id, &cell, session).await;
        }
        self.interrupt_legacy(chat_id, &cell, session, scope).await
    }

    async fn interrupt_codex(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        session: Arc<dyn mainframe_adapter_api::AdapterSession>,
    ) -> Result<InterruptOutcome, AdapterError> {
        use mainframe_adapter_api::adapter::InputQuiescence;

        let Ok(_claim) = self.guards.lock_recover().interrupting.claim(chat_id) else {
            return Err(AdapterError::Message("Stop is already in progress".into()));
        };
        self.pause_interrupted_queue(chat_id, session.adapter_id());
        // A helper that outlives the turn marks the chat working, and no result clears that.
        let busy = session.input_quiescence() == InputQuiescence::Busy;
        let outcome = session.interrupt_with_outcome().await?;
        match outcome {
            InterruptOutcome::NothingToStop => self.repair_stale_working(chat_id, cell),
            InterruptOutcome::Stopped if busy => self.repair_stale_working(chat_id, cell),
            InterruptOutcome::ForceStopped => {
                let mut chat = cell.lock_recover().chat.clone();
                self.mark_context_lost_if_needed(chat_id, &mut chat);
            }
            InterruptOutcome::Stopped => {}
        }
        Ok(outcome)
    }

    fn repair_stale_working(&self, chat_id: &str, cell: &Arc<Mutex<ActiveChat>>) {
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
        self.pause_interrupted_queue(chat_id, &chat.adapter_id);
        let settled = self.shared.permissions.lock_recover().end_session(chat_id);
        update.emit(chat, None);
        self.settle_gates(chat_id, settled);
        self.shared.clear_turn_running(chat_id);
        self.event_handler
            .notify_chat_surface(ChatSurfaceEvent::TurnFinished {
                chat_id: chat_id.to_owned(),
                stop_reason: crate::chat_surface::TurnStopReason::Unknown,
            });
    }

    /// Interrupts a running turn or maintenance. An idle session is left
    /// alone, so its next turn is not reported as stopped.
    async fn interrupt_legacy(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        session: Arc<dyn mainframe_adapter_api::AdapterSession>,
        scope: StopScope,
    ) -> Result<InterruptOutcome, AdapterError> {
        let working = cell.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        let maintenance =
            self.shared.maintenance.active(chat_id) || !working && !session.ready_for_input();
        if !working && !maintenance {
            return Ok(self.stop_idle(chat_id, scope).await);
        }
        self.pause_interrupted_queue(chat_id, session.adapter_id());
        let turn = (scope == StopScope::Turn).then(|| self.shared.turn_requests(chat_id));
        let covers = |request: &ControlRequest| {
            let id = &request.request_id;
            turn.as_ref().is_none_or(|turn| turn.contains(id))
        };
        // Taken before the interrupt so the CLI's own cancellations raise nothing in their place.
        let (withdrawn, marked) = {
            let mut perms = self.shared.permissions.lock_recover();
            let withdrawn = perms.withdraw(chat_id, covers);
            let marked = !maintenance && perms.mark_interrupted(chat_id);
            if maintenance {
                perms.clear_interrupted(chat_id);
            }
            (withdrawn, marked)
        };

        // SIGINT causes the CLI to exit. Track the exit so sendMessage can wait.
        self.track_interrupt_exit(chat_id, cell);
        let outcome = match scope {
            StopScope::Everything => session.interrupt().await,
            StopScope::Turn => session.interrupt_foreground().await,
        };
        if outcome.is_err() && marked {
            self.shared
                .permissions
                .lock_recover()
                .clear_interrupted(chat_id);
        }
        self.conclude_stop(chat_id, outcome, withdrawn)?;
        Ok(InterruptOutcome::Stopped)
    }

    /// With no turn running, a Stop of everything still ends the chat's live
    /// background tasks; a Stop of the turn alone has nothing to do.
    async fn stop_idle(&self, chat_id: &str, scope: StopScope) -> InterruptOutcome {
        if scope == StopScope::Turn || self.shared.deps.tracker_list_live(chat_id).is_empty() {
            return InterruptOutcome::NothingToStop;
        }
        self.kill_tasks(chat_id).await;
        InterruptOutcome::Stopped
    }

    fn track_interrupt_exit(&self, chat_id: &str, cell: &Arc<Mutex<ActiveChat>>) {
        let Ok(claim) = self.guards.lock_recover().interrupting.claim(chat_id) else {
            return;
        };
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

    /// A Stop that worked settles the gates it took; one that failed puts them
    /// back and fails, so its caller knows the turn goes on.
    fn conclude_stop(
        &self,
        chat_id: &str,
        outcome: Result<(), AdapterError>,
        withdrawn: Withdrawal,
    ) -> Result<(), AdapterError> {
        let permissions = &self.shared.permissions;
        if let Err(err) = outcome {
            warn!(error = ?err, chat_id, "interrupt failed, its gates stay open");
            permissions.lock_recover().restore(chat_id, withdrawn);
            self.publish_gates(chat_id, true);
            return Err(err);
        }
        let settled = permissions.lock_recover().settle(chat_id, withdrawn);
        self.settle_gates(chat_id, settled);
        self.publish_gates(chat_id, false);
        Ok(())
    }

    /// The requests the Stop left heading their lane go out, and a turn that
    /// goes on waiting on none of its own runs again.
    fn publish_gates(&self, chat_id: &str, turn_goes_on: bool) {
        for event in self.shared.gates_changed(chat_id, turn_goes_on) {
            self.event_handler.notify_chat_surface(event);
        }
    }

    /// Gates the daemon stopped waiting on: every client still holding one is
    /// told, and a late answer is dropped.
    fn settle_gates(&self, chat_id: &str, request_ids: Vec<String>) {
        for request_id in request_ids {
            self.event_handler
                .notify_chat_surface(ChatSurfaceEvent::GateResolved {
                    chat_id: chat_id.to_owned(),
                    request_id,
                });
        }
    }
    fn pause_interrupted_queue(&self, chat_id: &str, adapter_id: &str) {
        if self.shared.holds_turn_queue(adapter_id) && self.shared.pause_for_interrupt(chat_id) {
            self.event_handler
                .notify_chat_surface(ChatSurfaceEvent::QueueChanged {
                    chat_id: chat_id.to_owned(),
                    refs: self.shared.queued_for_chat(chat_id),
                });
        }
    }
}
