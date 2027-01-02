use super::*;
use crate::permission_manager::finished_plan_request;

impl EventHandler {
    pub(crate) fn fail_plan_restart(&self, chat_id: &str) {
        let sink = self.session_sink(chat_id, None);
        sink.clear_exit_state(
            self.shared.active(chat_id),
            false,
            false,
            "The provider could not restart the approved plan.",
        );
    }
}

impl SessionSinkImpl {
    /// Not left to `ProcessStopped`, which a slow reader can miss.
    pub(super) fn revoke_credential(&self) {
        if let Some(session_id) = &self.built_for_session_id {
            self.shared.orchestration.session_exited(session_id);
        }
    }

    pub(super) fn handle_exit(&self, _code: Option<i32>) {
        self.finish_tool_timing();
        self.handle_stop_hook_status(None);
        self.end_partial_overlay();
        self.display.flush(&self.chat_id);

        let cell = self.shared.active(&self.chat_id);
        let session_id = cell.as_deref().and_then(Self::active_session_id);
        if let Some(built) = &self.built_for_session_id
            && let Some(sid) = &session_id
            && sid != built
        {
            return;
        }
        self.clear_provider_commands(cell.as_deref());
        let expected = cell
            .as_deref()
            .and_then(|cell| self.take_expected_exit(cell));
        let detached = session_id.is_none() && self.built_for_session_id.is_some();
        let session_id = session_id
            .or_else(|| self.built_for_session_id.clone())
            .unwrap_or_default();
        debug!(session_id, chat_id = self.chat_id, "session exited");

        self.shared.active_queue_echoes.remove(&self.chat_id);
        self.settle_exit_queue(expected);

        self.shared.deps.tracker_end_all_running(&self.chat_id);
        self.shared.deps.workflow_runs_stop_all(&self.chat_id);

        if !detached || expected.is_some() {
            self.end_gates(expected.is_none());
        }
        let interrupted =
            self.force_stopping.swap(false, Ordering::Relaxed) || expected == Some(false);
        if expected != Some(true) {
            self.clear_exit_state(
                cell,
                interrupted,
                expected.is_some() || detached,
                "The provider process exited before the turn finished.",
            );
        }
        self.shared.emit(DaemonEvent::ProcessStopped {
            process_id: session_id,
        });
    }

    fn settle_exit_queue(&self, expected: Option<bool>) {
        let uncertain = self.shared.expose_uncertain_delivery(&self.chat_id, None);
        if expected != Some(true) {
            self.pause_held_queue("Session ended");
        }
        if uncertain {
            self.notify_surface(ChatSurfaceEvent::QueueChanged {
                chat_id: self.chat_id.clone(),
                refs: self.shared.queued_for_chat(&self.chat_id),
            });
        }
        self.clear_exit_queue();
    }

    fn active_session_id(cell: &Mutex<ActiveChat>) -> Option<String> {
        cell.lock_recover()
            .session
            .as_ref()
            .map(|session| session.id().to_owned())
    }

    fn take_expected_exit(&self, cell: &Mutex<ActiveChat>) -> Option<bool> {
        let session_id = self.built_for_session_id.as_ref()?;
        let mut active = cell.lock_recover();
        let (expected_id, _) = active.expected_exit.as_ref()?;
        if expected_id != session_id {
            return None;
        }
        active
            .expected_exit
            .take()
            .map(|(_, continues_turn)| continues_turn)
    }

    pub(super) fn handle_error(&self, error: mainframe_adapter_api::AdapterError) {
        self.pause_held_queue("Error: Provider error");
        if self.shared.maintenance.active(&self.chat_id) {
            warn!(chat_id = self.chat_id, "idle compaction session error");
            return;
        }
        self.shared.emit(DaemonEvent::Error {
            chat_id: Some(self.chat_id.clone()),
            error: error.to_string(),
        });
    }
    fn clear_exit_queue(&self) {
        let persisted = self
            .shared
            .best_effort(
                &self.chat_id,
                self.shared.deps.idle_queue_list(&self.chat_id),
                Vec::new(),
            )
            .into_iter()
            .map(|input| input.message.id)
            .collect::<HashSet<_>>();
        let dropped = self
            .messages
            .lock_recover()
            .drop_unconfirmed(&self.chat_id, &persisted);
        self.shared
            .clear_exited_queue_refs(&self.chat_id, &persisted);
        if dropped {
            self.emit_display();
            self.notify_surface(ChatSurfaceEvent::QueueChanged {
                chat_id: self.chat_id.clone(),
                refs: self.shared.queued_for_chat(&self.chat_id),
            });
        }
    }

    fn end_gates(&self, crashed: bool) {
        let asked = self.shared.asked_calls(&self.chat_id);
        self.resolve_pending_gates();
        if crashed {
            self.ask_finished_plan_again(&asked);
        }
    }

    pub(super) fn resolve_pending_gates(&self) {
        let requests = self.permissions.lock_recover().end_session(&self.chat_id);
        for request_id in requests {
            self.notify_surface(ChatSurfaceEvent::GateResolved {
                chat_id: self.chat_id.clone(),
                request_id,
            });
        }
    }

    /// A finished plan needs no process to wait in, unlike what a turn asked.
    fn ask_finished_plan_again(&self, asked: &[String]) {
        if self.shared.stopping.load(Ordering::SeqCst) {
            return;
        }
        let messages = self.messages.lock_recover().shared(&self.chat_id);
        let plan =
            messages.and_then(|messages| finished_plan_request(&self.chat_id, &messages, asked));
        if let Some(plan) = plan {
            self.handle_permission(plan, None);
        }
    }

    fn withdraw_credential_requests(&self) {
        if let Some(waits) = self.shared.credential_waits.get() {
            waits.withdraw_approvals(&self.chat_id);
        }
    }

    fn clear_exit_state(
        &self,
        cell: Option<Arc<Mutex<ActiveChat>>>,
        interrupted: bool,
        expected: bool,
        failure: &str,
    ) {
        if !expected {
            self.withdraw_credential_requests();
        }
        let in_automation = self.in_automation_step();
        if let Some(cell) = &cell {
            let was_working =
                cell.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
            let reason = (was_working && (!expected || interrupted)).then_some(if interrupted {
                ChatUpdatedReason::Interrupted
            } else {
                ChatUpdatedReason::Error
            });
            if reason == Some(ChatUpdatedReason::Error) {
                self.record_turn_error(failure, false);
            }
            let chat = end_turn(&mut cell.lock_recover(), reason, failure);
            self.shared
                .prepare_live_update(
                    &self.chat_id,
                    &ChatPatch {
                        failed_at: Some(chat.failed_at.clone()),
                        failure_reason: Some(chat.failure_reason.clone()),
                        unread_at: Some(chat.unread_at.clone()),
                        process_state: Some(None),
                        ..Default::default()
                    },
                )
                .emit(chat, reason);
            if reason == Some(ChatUpdatedReason::Error) {
                self.notify_turn_error(in_automation);
            }
            if reason.is_some() {
                self.notify_surface(ChatSurfaceEvent::TurnFinished {
                    chat_id: self.chat_id.clone(),
                    stop_reason: if interrupted {
                        TurnStopReason::Cancelled
                    } else {
                        TurnStopReason::Error
                    },
                });
            }
        }
    }
}

/// The chat once its process is gone, with why its turn ended if one ran.
fn end_turn(
    active: &mut ActiveChat,
    reason: Option<ChatUpdatedReason>,
    failure: &str,
) -> mainframe_types::chat::Chat {
    let failed = reason == Some(ChatUpdatedReason::Error);
    if failed {
        active.chat.failed_at = Some(mainframe_types::time::now_iso8601());
        active.chat.failure_reason = Some(failure.to_owned());
        active.chat.unread_at = active.chat.failed_at.clone();
    }
    let was_working = active.chat.process_state == Some(Some(ProcessState::Working));
    active.cut_short = was_working && !failed;
    active.chat.process_state = Some(None);
    active.running_since_ms = None;
    active.turn_started_at = None;
    active.chat.clone()
}
