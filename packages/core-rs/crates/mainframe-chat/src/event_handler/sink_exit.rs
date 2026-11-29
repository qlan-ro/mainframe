use super::*;

impl SessionSinkImpl {
    pub(super) fn handle_exit(&self, _code: Option<i32>) {
        self.finish_tool_timing();
        if self.take_partial_overlay() {
            self.emit_display();
        }

        let cell = self.shared.active(&self.chat_id);
        let session_id = cell.as_ref().and_then(|c| {
            c.lock_recover()
                .session
                .as_ref()
                .map(|s| s.id().to_string())
        });
        if let Some(built) = &self.built_for_session_id
            && let Some(sid) = &session_id
            && sid != built
        {
            return;
        }
        let session_id = session_id.unwrap_or_default();
        debug!(session_id, chat_id = self.chat_id, "session exited");

        self.shared.active_queue_echoes.remove(&self.chat_id);
        let uncertain = self.shared.expose_uncertain_delivery(&self.chat_id, None);
        self.pause_held_queue("Session ended");
        if uncertain {
            self.notify_surface(ChatSurfaceEvent::QueueChanged {
                chat_id: self.chat_id.clone(),
                refs: self.shared.queued_for_chat(&self.chat_id),
            });
        }
        let retained = self.retain_unacknowledged_steers();
        self.clear_exit_queue(retained);

        self.shared.deps.tracker_end_all_running(&self.chat_id);
        self.shared.deps.workflow_runs_stop_all(&self.chat_id);

        self.clear_exit_state(cell);
        self.shared.emit(DaemonEvent::ProcessStopped {
            process_id: session_id,
        });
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
    fn retain_unacknowledged_steers(&self) -> HashSet<String> {
        use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};

        let refs = self.shared.queued_for_chat(&self.chat_id);
        let messages = self.messages.lock_recover();
        let inputs: Vec<_> = refs
            .into_iter()
            .filter(|row| row.steered == Some(true))
            .filter_map(|row| {
                let message = messages
                    .get(&self.chat_id)?
                    .iter()
                    .find(|msg| msg.id == row.message_id)?
                    .clone();
                let mut input = QueuedInput {
                    delivery: DeliveryState::Unconfirmed,
                    uuid: row.uuid,
                    content: row.content,
                    attachment_ids: row.attachment_ids,
                    message,
                    prepared_text: String::new(),
                    text_prefix: String::new(),
                    images: Vec::new(),
                    command: None,
                    attempt: None,
                };
                input.set_delivery(DeliveryState::Unconfirmed);
                Some(input)
            })
            .collect();
        drop(messages);
        let mut retained = HashSet::new();
        for input in inputs {
            if self.shared.persist_exit_steer(&self.chat_id, &input) {
                retained.insert(input.message.id.clone());
            }
            if let Some(row) = self
                .shared
                .queued_refs
                .lock_recover()
                .iter_mut()
                .find(|row| row.chat_id == self.chat_id && row.uuid == input.uuid)
            {
                *row = input.queued_ref(&self.chat_id);
            }
        }
        retained
    }

    fn clear_exit_queue(&self, mut retained: HashSet<String>) {
        let volatile = self.shared.volatile_steers.lock_recover();
        if let Some(inputs) = volatile.get(&self.chat_id) {
            retained.extend(inputs.iter().map(|input| input.message.id.clone()));
        }
        drop(volatile);
        let converted = !retained.is_empty();
        retained.extend(
            self.shared
                .best_effort(
                    &self.chat_id,
                    self.shared.deps.idle_queue_list(&self.chat_id),
                    Vec::new(),
                )
                .into_iter()
                .map(|input| input.message.id),
        );
        let had_queued = self
            .messages
            .lock_recover()
            .strip_queued_except(&self.chat_id, &retained);
        self.shared
            .clear_exited_queue_refs(&self.chat_id, &retained);
        if had_queued || converted {
            self.emit_display();
            self.notify_surface(ChatSurfaceEvent::QueueChanged {
                chat_id: self.chat_id.clone(),
                refs: self.shared.queued_for_chat(&self.chat_id),
            });
        }
    }
    fn clear_exit_state(&self, cell: Option<Arc<Mutex<ActiveChat>>>) {
        if let Some(cell) = &cell {
            let (chat, was_working) = {
                let mut guard = cell.lock_recover();
                let was_working = guard.chat.process_state == Some(Some(ProcessState::Working));
                guard.chat.process_state = Some(None);
                guard.running_since_ms = None;
                (guard.chat.clone(), was_working)
            };
            self.shared
                .prepare_live_update(
                    &self.chat_id,
                    &ChatPatch {
                        process_state: Some(None),
                        ..Default::default()
                    },
                )
                .emit(chat, None);
            if was_working {
                self.notify_surface(ChatSurfaceEvent::TurnFinished {
                    chat_id: self.chat_id.clone(),
                    stop_reason: TurnStopReason::Error,
                });
            }
        }
    }
}
