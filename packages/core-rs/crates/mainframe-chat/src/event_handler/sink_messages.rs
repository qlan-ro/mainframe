use super::*;

impl EventHandler {
    pub(crate) fn turn_began(&self, chat_id: &str) {
        self.session_sink(chat_id, None).promote_working();
    }
}

impl SessionSinkImpl {
    pub(super) fn handle_message(
        &self,
        content: Vec<MessageContent>,
        metadata: Option<MessageMetadata>,
        presentation: Option<mainframe_types::transcript_presentation::TranscriptPresentation>,
    ) {
        let out_of_turn = metadata.as_ref().is_some_and(|meta| meta.out_of_turn);
        if !out_of_turn {
            if self.refuse_turn_when_read_only() {
                return;
            }
            self.promote_working();
        }
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        debug!(
            chat_id = self.chat_id,
            block_count = content.len(),
            "assistant message received"
        );

        if !out_of_turn
            && !content.iter().any(crate::handoff::items::is_subagent_block)
            && presentation
                .as_ref()
                .and_then(|p| p.parent_tool_use_id.as_ref())
                .is_none()
        {
            self.take_partial_overlay();
        }

        self.track_tools(&content);
        self.enter_plan_mode(&content);
        let cleaned = self.clean_content(content);
        let (mut meta, vendor_id) = self.message_metadata(metadata);
        if let Some(context) = presentation.filter(|p| p.is_valid())
            && let Ok(value) = serde_json::to_value(context)
        {
            meta.insert(
                mainframe_types::transcript_presentation::PRESENTATION_CONTEXT_KEY.into(),
                value,
            );
        }
        let message =
            self.transient_with_id(ChatMessageType::Assistant, cleaned, Some(meta), vendor_id);
        if !out_of_turn {
            self.remember_completion_text(&message);
        }
        self.append_timed_and_display(message);
    }
    /// An assistant message or a streamed reply while the chat is not `Working`
    /// means the CLI began a turn without a user send (e.g. after a
    /// background-task notification): the daemon observes the turn here. The
    /// turn takes the chat back from an idle-compaction reservation, under the
    /// cell lock the reservation is taken under.
    pub(super) fn promote_working(&self) {
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return;
        };
        let updated = {
            let mut guard = cell.lock_recover();
            if self.shared.maintenance.yield_to_turn(&self.chat_id) {
                tracing::info!(
                    chat_id = self.chat_id,
                    "provider turn took the chat back from idle compaction"
                );
            }
            if guard.chat.process_state != Some(Some(ProcessState::Working)) {
                guard.chat.failed_at = None;
                guard.chat.failure_reason = None;
                guard.chat.stopped_by = None;
                guard.chat.process_state = Some(Some(ProcessState::Working));
                Some(guard.chat.clone())
            } else {
                None
            }
        };
        if let Some(chat) = updated {
            self.shared
                .prepare_live_update(
                    &chat.id,
                    &ChatPatch {
                        failed_at: Some(None),
                        failure_reason: Some(None),
                        stopped_by: Some(None),
                        process_state: Some(Some(ProcessState::Working)),
                        ..Default::default()
                    },
                )
                .emit(chat, None);
            self.notify_surface(self.shared.turn_started_event(&self.chat_id));
        }
    }
    fn track_tools(&self, content: &[MessageContent]) {
        let categories = self.shared.deps.get_tool_categories(&self.chat_id);
        for block in content {
            if let MessageContent::Node(MessageContentNode::ToolUse {
                id, name, input, ..
            }) = block
            {
                if (name == "Write" || name == "Edit")
                    && let Some(fp) = input.get("file_path").and_then(|v| v.as_str())
                {
                    self.pending_file_paths
                        .lock_recover()
                        .insert(id.clone(), fp.to_string());
                }
                if categories
                    .as_ref()
                    .is_some_and(|c| c.subagent.contains(name))
                {
                    self.pending_subagent_ids.lock_recover().insert(id.clone());
                }
                if creates_worktree(name, input) {
                    self.pending_worktree_triggers
                        .lock_recover()
                        .insert(id.clone());
                }
                if moves_transcript(name) {
                    self.pending_transcript_moves
                        .lock_recover()
                        .insert(id.clone());
                }
            }
        }
    }
    fn enter_plan_mode(&self, content: &[MessageContent]) {
        let has_enter_plan_mode = content.iter().any(|b| {
            matches!(b, MessageContent::Node(MessageContentNode::ToolUse { name, .. }) if name == "EnterPlanMode")
        });
        if has_enter_plan_mode && let Some(cell) = self.shared.active(&self.chat_id) {
            let updated = {
                let mut guard = cell.lock_recover();
                if guard.chat.plan_mode != Some(true) {
                    guard.chat.plan_mode = Some(true);
                    Some(guard.chat.clone())
                } else {
                    None
                }
            };
            if let Some(chat) = updated {
                self.shared
                    .prepare_live_update(
                        &chat.id,
                        &ChatPatch {
                            plan_mode: Some(true),
                            ..Default::default()
                        },
                    )
                    .emit(chat, None);
            }
        }
    }
    pub(super) fn clean_content(&self, content: Vec<MessageContent>) -> Vec<MessageContent> {
        content
            .into_iter()
            .map(|block| match block {
                MessageContent::Leaf(LeafContent::Text {
                    text,
                    parent_tool_use_id,
                }) => {
                    let stripped = self.shared.deps.strip_command_tags(&text);
                    MessageContent::Leaf(LeafContent::Text {
                        text: stripped,
                        parent_tool_use_id,
                    })
                }
                other => other,
            })
            .collect()
    }
    fn message_metadata(
        &self,
        metadata: Option<MessageMetadata>,
    ) -> (HashMap<String, serde_json::Value>, Option<String>) {
        let adapter_id = self.shared.active(&self.chat_id).and_then(|c| {
            c.lock_recover()
                .session
                .as_ref()
                .map(|s| s.adapter_id().to_string())
        });
        let mut meta: HashMap<String, serde_json::Value> = HashMap::new();
        if let Some(a) = adapter_id {
            meta.insert("adapterId".to_string(), serde_json::Value::String(a));
        }
        let mut vendor_id = None;
        if let Some(m) = metadata {
            vendor_id = m.vendor_id;
            if let Some(group) = m.turn_group {
                meta.insert(
                    mainframe_types::transcript_presentation::TURN_GROUP_KEY.into(),
                    serde_json::Value::String(group),
                );
            }
            if let Some(event) = m.hidden_prompt_event {
                meta.insert(
                    mainframe_types::transcript_presentation::HIDDEN_PROMPT_EVENT_KEY.into(),
                    serde_json::Value::String(event),
                );
            }
            if !m.ended_tasks.is_empty()
                && let Ok(ended) = serde_json::to_value(&m.ended_tasks)
            {
                meta.insert(
                    mainframe_types::transcript_presentation::ENDED_TASKS_KEY.into(),
                    ended,
                );
            }
            if let Some(model) = m.model {
                meta.insert("model".to_string(), serde_json::Value::String(model));
            }
            if let Some(usage) = m.usage
                && let Ok(v) = serde_json::to_value(usage)
            {
                meta.insert("usage".to_string(), v);
            }
        }
        (meta, vendor_id)
    }
}
