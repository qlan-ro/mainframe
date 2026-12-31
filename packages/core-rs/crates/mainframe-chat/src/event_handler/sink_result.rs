use super::failure_text::{error_text, failure_reason, pause_reason};
use super::sink_limit::stopped_by;
use super::*;
use mainframe_db::chats::TurnResult;
use mainframe_types::stopped::StoppedBy;

enum ResultSource {
    Claude(String),
    UnidentifiedClaude,
    Additive,
}

impl SessionSinkImpl {
    fn result_source(&self, active: &ActiveChat) -> Option<ResultSource> {
        if !self.matches_session(active) {
            return None;
        }
        let chat = &active.chat;
        Some(
            match (chat.adapter_id.as_str(), chat.vendor_session_id.as_deref()) {
                ("claude", Some(id)) if !id.trim().is_empty() => {
                    ResultSource::Claude(id.to_owned())
                }
                ("claude", _) => ResultSource::UnidentifiedClaude,
                _ => ResultSource::Additive,
            },
        )
    }

    pub(super) fn handle_result(&self, data: SessionResult) {
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return;
        };
        let Some(source) = self.result_source(&cell.lock_recover()) else {
            return;
        };
        let in_step = self.in_automation_step();
        // Adapters swallow maintenance results, so this ends a real turn.
        if self.shared.maintenance.active(&self.chat_id) {
            self.promote_working();
        }
        self.end_partial_overlay();
        self.shared
            .active_queue_echoes
            .remove_if(&self.chat_id, |_, echo| !echo.task_result);
        self.retire_fork();
        let held_queue = self.holds_turn_queue();
        let remaining = if held_queue {
            0
        } else {
            self.reconcile_result_queue().len()
        };
        let text = self.completion_text.lock_recover().take();
        let reason = self.result_reason(&data);
        let stopped = self.record_failure(&cell, &data, reason, (remaining, in_step));
        let limited = matches!(stopped, Some((StoppedBy::Limit { .. }, _)));
        let temporary = cell.lock_recover().chat.temporary;
        let turn = self.turn_result(&data, remaining, reason, text.clone(), temporary);
        let turn = stopped.into_iter().fold(turn, stopped_by);
        let (update, cost) = self.persist_result(&cell, turn, source);
        self.deliver_handoff();
        let completed =
            reason == ChatUpdatedReason::Completed && data.subtype.as_deref() == Some("success");
        self.complete_run(&cell, completed);
        self.emit_result_state(update, &cell, reason);
        let self_started = !self.emit_turn_duration(&cell);
        match reason {
            ChatUpdatedReason::Error if limited => self.notify_limit(&cell, in_step),
            ChatUpdatedReason::Error => self.notify_turn_error(in_step),
            ChatUpdatedReason::Completed => {
                self.notify_result_complete(text, cost, (in_step, self_started));
            }
            ChatUpdatedReason::Interrupted => {}
        }
        if held_queue {
            self.release_held_queue_after_result(completed);
        }
        self.shared.schedule_idle_evaluation(&self.chat_id);
    }

    fn complete_run(&self, cell: &Arc<Mutex<ActiveChat>>, completed: bool) {
        let generation = cell.lock_recover().real_run_generation.take();
        if let Some(generation) = generation
            && self
                .shared
                .deps
                .idle_run_complete(&self.chat_id, &generation, completed.then(now_ms))
                .is_err()
        {
            warn!(
                chat_id = self.chat_id,
                "idle run completion persistence failed"
            );
        }
    }

    fn release_held_queue_after_result(&self, completed: bool) {
        if completed {
            self.shared.schedule_maintenance_drain(&self.chat_id);
        } else {
            self.pause_held_queue("Error: Turn did not complete");
        }
    }

    fn retire_fork(&self) {
        if let Some(pending) = storage_event!(
            self.shared, Some(&self.chat_id);
            self.shared.deps.get_pending_fork(&self.chat_id)
        ) {
            storage_event!(
                self.shared, Some(&self.chat_id);
                self.shared.deps.clear_pending_fork(&self.chat_id)
            );
            let chat_id = self.chat_id.clone();
            let snapshot_dir = pending.snapshot_dir;
            tokio::spawn(async move {
                if let Err(err) = tokio::fs::remove_dir_all(&snapshot_dir).await
                    && err.kind() != std::io::ErrorKind::NotFound
                {
                    warn!(error = %err,
                        chat_id,
                        snapshot_dir,
                        "failed to remove a retired fork's snapshot directory"
                    );
                }
            });
        }
    }

    fn turn_result(
        &self,
        data: &SessionResult,
        remaining: usize,
        reason: ChatUpdatedReason,
        answer: Option<String>,
        temporary: bool,
    ) -> TurnResult {
        let (first_message_id, last_message_id) = self.turn_message_ids();
        let usage = data.usage.as_ref();
        let failed = reason == ChatUpdatedReason::Error && remaining == 0;
        TurnResult {
            pending_init: self.pending_claude_init.lock_recover().clone(),
            reported_cost: data.total_cost_usd,
            tokens_input: usage.and_then(|u| u.input_tokens).unwrap_or_default(),
            tokens_output: usage.and_then(|u| u.output_tokens).unwrap_or_default(),
            first_message_id,
            last_message_id,
            // A zero means unknown and must preserve the last measured context size.
            context_tokens: data.context_tokens.filter(|&n| n > 0),
            process_state: if remaining > 0 {
                ProcessState::Working
            } else {
                ProcessState::Idle
            },
            last_answer: answer.filter(|_| reason == ChatUpdatedReason::Completed && !temporary),
            unread: reason != ChatUpdatedReason::Interrupted && remaining == 0,
            failed_at: failed.then(now_iso8601),
            failure_reason: (failed && !temporary).then(|| failure_reason(error_text(data))),
            stopped_by: None,
            updated_at: now_iso8601(),
        }
    }

    fn persist_result(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        turn: TurnResult,
        source: ResultSource,
    ) -> (crate::chat_manager::PendingChatUpdate<'_>, Option<f64>) {
        let (update, totals, cost) = match source {
            ResultSource::Claude(id) => {
                let (update, totals) = self.shared.prepare_claude_result(&self.chat_id, &id, &turn);
                if totals.is_some() && turn.pending_init.is_some() {
                    *self.pending_claude_init.lock_recover() = None;
                }
                let cost = totals
                    .as_ref()
                    .and_then(|t| turn.reported_cost.map(|_| t.charge));
                (update, totals, cost)
            }
            ResultSource::UnidentifiedClaude | ResultSource::Additive => {
                let cost = matches!(source, ResultSource::Additive)
                    .then_some(turn.reported_cost.unwrap_or_default());
                let charge = cost.unwrap_or_default();
                let totals = turn.totals(&cell.lock_recover().chat, charge);
                let update = self
                    .shared
                    .prepare_live_update(&self.chat_id, &turn.patch(&totals));
                if let Some(store) = self.shared.deps.segment_store() {
                    store.add_result(&self.chat_id, &turn.segment_delta(charge));
                }
                (update, Some(totals), cost)
            }
        };
        let mut active = cell.lock_recover();
        let chat = &mut active.chat;
        chat.process_state = Some(Some(turn.process_state));
        chat.failed_at = turn.failed_at;
        chat.failure_reason = turn.failure_reason;
        chat.stopped_by = turn.stopped_by;
        chat.last_answer = turn.last_answer;
        chat.outcome = None;
        if turn.unread {
            chat.unread_at = Some(turn.updated_at.clone());
        }
        chat.updated_at = turn.updated_at;
        if let Some(totals) = totals {
            chat.total_cost = totals.total_cost;
            chat.total_tokens_input = totals.total_tokens_input;
            chat.total_tokens_output = totals.total_tokens_output;
            if let Some(tokens) = turn.context_tokens {
                chat.last_context_tokens_input = tokens;
            }
        }
        (update, cost)
    }

    fn result_reason(&self, data: &SessionResult) -> ChatUpdatedReason {
        let force_stopping = self.force_stopping.swap(false, Ordering::Relaxed);
        let was_interrupted = self
            .permissions
            .lock_recover()
            .clear_interrupted(&self.chat_id)
            || force_stopping
            || data.subtype.as_deref() == Some("interrupted");
        self.settle_turn_gates();

        let is_error = data.is_error == Some(true)
            || (data.subtype.as_deref() == Some("error_during_execution")
                && data.is_error != Some(false));
        if was_interrupted || is_error {
            self.finish_tool_timing();
            let reason = if was_interrupted {
                "Interrupted".into()
            } else {
                let pause = data.cut_off.as_ref().map(crate::chat_manager::pause_of);
                pause.map_or_else(|| pause_reason(data), str::to_owned)
            };
            self.pause_held_queue(&reason);
        }
        if was_interrupted {
            ChatUpdatedReason::Interrupted
        } else if is_error {
            ChatUpdatedReason::Error
        } else {
            ChatUpdatedReason::Completed
        }
    }
    fn emit_result_state(
        &self,
        update: crate::chat_manager::PendingChatUpdate<'_>,
        cell: &Arc<Mutex<ActiveChat>>,
        reason: ChatUpdatedReason,
    ) {
        let chat = cell.lock_recover().chat.clone();
        debug!(
            chat_id = self.chat_id,
            ?reason,
            "emitting chat.updated with processState=idle"
        );
        self.display.flush(&self.chat_id);
        update.emit(chat, Some(reason));
        self.shared.clear_turn_running(&self.chat_id);
        self.notify_surface(ChatSurfaceEvent::TurnFinished {
            chat_id: self.chat_id.clone(),
            stop_reason: match reason {
                ChatUpdatedReason::Interrupted => TurnStopReason::Cancelled,
                ChatUpdatedReason::Error => TurnStopReason::Error,
                ChatUpdatedReason::Completed => TurnStopReason::Completed,
            },
        });
    }
    /// Returns whether the turn has a start: one the provider began by itself has none.
    fn emit_turn_duration(&self, cell: &Arc<Mutex<ActiveChat>>) -> bool {
        let turn_started_at = cell.lock_recover().turn_started_at.take();
        if let Some(started) = turn_started_at {
            let turn_duration_ms = now_ms() - started;
            let mut md: HashMap<String, serde_json::Value> = HashMap::new();
            md.insert(
                "turnDurationMs".to_string(),
                serde_json::json!(turn_duration_ms),
            );
            let timing = self.transient(ChatMessageType::System, Vec::new(), Some(md));
            self.messages.lock_recover().append(&self.chat_id, timing);
            self.display.emit(&self.chat_id);
        }
        turn_started_at.is_some()
    }
}
