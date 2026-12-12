use super::*;
use std::borrow::Cow;

impl SessionSinkImpl {
    pub(super) fn handle_result(&self, data: SessionResult) {
        // Adapters swallow their own compaction's result, so one that reaches a
        // reserved chat ends a real turn, even one that streamed nothing first.
        if self.shared.maintenance.active(&self.chat_id) {
            self.promote_working();
        }
        if self.take_partial_overlay() {
            self.emit_display();
        }
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return;
        };
        self.shared
            .active_queue_echoes
            .remove_if(&self.chat_id, |_, echo| !echo.task_result);
        self.retire_fork();
        let cost = data.total_cost_usd.unwrap_or(0.0);
        let totals = self.result_totals(&cell, &data);
        let now = now_iso8601();
        let held_queue = self.holds_turn_queue();
        let remaining = if held_queue {
            0
        } else {
            self.reconcile_result_queue().len()
        };
        let reason = self.result_reason(&data);
        if reason == ChatUpdatedReason::Error {
            self.record_result_error(&data);
        }
        let update = self.persist_result(&cell, &data, totals, remaining, now);
        self.record_segment_result(&data);
        let completed =
            reason == ChatUpdatedReason::Completed && data.subtype.as_deref() == Some("success");
        self.complete_run(&cell, completed);
        self.emit_result_state(update, &cell, reason);
        self.emit_turn_duration(&cell);
        match reason {
            ChatUpdatedReason::Error => self.notify_result_error(),
            ChatUpdatedReason::Completed => self.notify_result_complete(cost),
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
    fn result_totals(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        data: &SessionResult,
    ) -> (f64, i64, i64) {
        let cost = data.total_cost_usd.unwrap_or(0.0);
        let tokens_input = data
            .usage
            .as_ref()
            .and_then(|u| u.input_tokens)
            .unwrap_or(0);
        let tokens_output = data
            .usage
            .as_ref()
            .and_then(|u| u.output_tokens)
            .unwrap_or(0);

        {
            let guard = cell.lock_recover();
            (
                guard.chat.total_cost + cost,
                guard.chat.total_tokens_input + tokens_input,
                guard.chat.total_tokens_output + tokens_output,
            )
        }
    }
    fn persist_result(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        data: &SessionResult,
        totals: (f64, i64, i64),
        queue_remaining: usize,
        now: String,
    ) -> crate::chat_manager::PendingChatUpdate<'_> {
        let next_process_state = if queue_remaining > 0 {
            ProcessState::Working
        } else {
            ProcessState::Idle
        };

        // Context size: prefer the adapter's explicit per-turn report
        // (`contextTokens`; None = "unknown this turn — keep the stored value").
        // Each adapter resolves the value at its source: claude sends the last
        // parent assistant usage (or None when unknown), and Codex sends this
        // turn's raw input usage. So None always means
        // "keep stored" here; a zero must never clobber a real stored size.
        let context_update: Option<i64> = data.context_tokens.filter(|&v| v > 0);

        let update = self.shared.prepare_live_update(
            &self.chat_id,
            &ChatPatch {
                total_cost: Some(totals.0),
                total_tokens_input: Some(totals.1),
                total_tokens_output: Some(totals.2),
                last_context_tokens_input: context_update,
                process_state: Some(Some(next_process_state)),
                updated_at: Some(now.clone()),
                ..Default::default()
            },
        );
        {
            let mut guard = cell.lock_recover();
            guard.chat.total_cost = totals.0;
            guard.chat.total_tokens_input = totals.1;
            guard.chat.total_tokens_output = totals.2;
            if let Some(v) = context_update {
                guard.chat.last_context_tokens_input = v;
            }
            guard.chat.process_state = Some(Some(next_process_state));
            guard.chat.updated_at = now;
        }
        update
    }
    fn result_reason(&self, data: &SessionResult) -> ChatUpdatedReason {
        let force_stopping = self.force_stopping.swap(false, Ordering::Relaxed);
        let was_interrupted = self
            .permissions
            .lock_recover()
            .clear_interrupted(&self.chat_id)
            || force_stopping
            || data.subtype.as_deref() == Some("interrupted");
        self.resolve_pending_gates();

        let is_error = data.is_error == Some(true)
            || (data.subtype.as_deref() == Some("error_during_execution")
                && data.is_error != Some(false));
        if was_interrupted || is_error {
            self.finish_tool_timing();
            let reason = if was_interrupted {
                "Interrupted".into()
            } else {
                result_error_headline(data).map_or("Error: Turn failed".into(), cap_pause_reason)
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
    fn emit_turn_duration(&self, cell: &Arc<Mutex<ActiveChat>>) {
        let turn_started_at = cell.lock_recover().turn_started_at.take();
        if let Some(started) = turn_started_at {
            let turn_duration_ms = now_ms() - started;
            let mut md: HashMap<String, serde_json::Value> = HashMap::new();
            md.insert(
                "turnDurationMs".to_string(),
                serde_json::json!(turn_duration_ms),
            );
            let timing = self.transient(ChatMessageType::System, Vec::new(), Some(md));
            self.append_and_display(timing);
        }
    }
}

fn result_error_headline(data: &SessionResult) -> Option<&str> {
    data.result
        .as_deref()
        .and_then(|detail| detail.lines().map(str::trim).find(|line| !line.is_empty()))
}

const PAUSE_REASON_MAX_CHARS: usize = 60;

fn cap_pause_reason(reason: &str) -> Cow<'_, str> {
    if reason.chars().count() <= PAUSE_REASON_MAX_CHARS {
        return Cow::Borrowed(reason);
    }
    let end = reason
        .char_indices()
        .nth(PAUSE_REASON_MAX_CHARS - 1)
        .map_or(reason.len(), |(i, _)| i);
    let head = &reason[..end];
    let head = head
        .rfind(char::is_whitespace)
        .map_or(head, |i| &head[..i])
        .trim_end();
    Cow::Owned(format!("{head}…"))
}
