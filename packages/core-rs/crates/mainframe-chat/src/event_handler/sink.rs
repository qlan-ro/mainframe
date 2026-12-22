use super::*;

impl SessionSinkImpl {
    // Detached sinks can still clean up on exit, but cannot update or finish a turn.
    pub(super) fn matches_session(&self, active: &ActiveChat) -> bool {
        self.built_for_session_id.as_deref().is_none_or(|built| {
            active
                .session
                .as_ref()
                .is_some_and(|session| session.id() == built)
        })
    }

    pub(super) fn holds_turn_queue(&self) -> bool {
        self.shared.active(&self.chat_id).is_some_and(|cell| {
            cell.lock_recover().session.as_ref().is_some_and(|session| {
                crate::chat_manager::shared::holds_turn_queue(session.adapter_id())
            })
        })
    }

    pub(super) fn emit_display(&self) {
        let categories = self.shared.deps.get_tool_categories(&self.chat_id);
        emit_display_for(
            &self.chat_id,
            &self.messages,
            &self.partial_overlays,
            categories.as_ref(),
            self.shared.deps.as_ref(),
            self.chat_surface.get(),
        );
    }

    /// This sink's own key into [`PartialOverlays`] — `built_for_session_id`
    /// when known, matching the session-id guard `on_exit` already applies.
    pub(super) fn session_key(&self) -> &str {
        self.built_for_session_id.as_deref().unwrap_or_default()
    }

    /// Remove THIS session's overlay entry; reports whether one was present
    /// so abort paths (retry, result, exit) only re-emit when content
    /// vanishes. Never touches a different session's overlay for the same
    /// chat.
    pub(super) fn take_partial_overlay(&self) -> bool {
        self.partial_overlays
            .take(&self.chat_id, self.session_key())
    }

    /// Drop the document this session was writing: `call` returned, or its turn or attempt ended.
    pub(super) fn clear_live_html(&self, call: Option<&str>) {
        if self
            .shared
            .live_html
            .clear(&self.chat_id, self.session_key(), call)
        {
            self.announce_live_html();
        }
    }

    fn announce_live_html(&self) {
        self.shared.emit(DaemonEvent::HtmlPreviewsChanged {
            chat_id: Some(self.chat_id.clone()),
        });
    }

    pub(super) fn notify_surface(&self, event: ChatSurfaceEvent) {
        chat_surface::notify(self.chat_surface.get(), event);
    }

    pub(super) fn append_and_display(&self, message: ChatMessage) {
        self.messages.lock_recover().append(&self.chat_id, message);
        self.emit_display();
    }

    pub(super) fn transient(
        &self,
        r#type: ChatMessageType,
        content: Vec<MessageContent>,
        metadata: Option<HashMap<String, serde_json::Value>>,
    ) -> ChatMessage {
        self.transient_with_id(r#type, content, metadata, None)
    }

    /// `transient`, with an adapter-supplied id in place of a minted nanoid
    /// so live and replayed messages share the same id.
    pub(super) fn transient_with_id(
        &self,
        r#type: ChatMessageType,
        content: Vec<MessageContent>,
        metadata: Option<HashMap<String, serde_json::Value>>,
        vendor_id: Option<String>,
    ) -> ChatMessage {
        self.messages
            .lock_recover()
            .create_transient_message_with_vendor_id(
                &self.chat_id,
                r#type,
                content,
                metadata,
                vendor_id,
            )
    }

    /// Sends the chat's gate `events`, then, with `summary`, a `ChatUpdated`
    /// so the chat's summary shows whether it waits on the user.
    pub(super) fn publish_gates(&self, events: Vec<ChatSurfaceEvent>, summary: bool) {
        for event in events {
            self.notify_surface(event);
        }
        if summary && let Some(cell) = self.shared.active(&self.chat_id) {
            let chat = cell.lock_recover().chat.clone();
            self.shared
                .emit(DaemonEvent::ChatUpdated { chat, reason: None });
        }
    }
}

impl SessionSink for SessionSinkImpl {
    fn on_compact_with_metadata(&self, metadata: mainframe_types::compaction::CompactionMetadata) {
        self.handle_idle_compact(metadata);
    }
    fn on_maintenance_result(
        &self,
        request: mainframe_types::compaction::NativeCompactionRequest,
        _result: SessionResult,
    ) {
        self.shared.maintenance.finish(&self.chat_id, &request);
    }

    fn on_message_with_presentation(
        &self,
        content: Vec<MessageContent>,
        metadata: Option<MessageMetadata>,
        presentation: mainframe_types::transcript_presentation::TranscriptPresentation,
    ) {
        self.handle_message(content, metadata, Some(presentation));
    }
    fn on_message_partial_with_presentation(
        &self,
        api_message_id: &str,
        content: Vec<MessageContent>,
        presentation: mainframe_types::transcript_presentation::TranscriptPresentation,
    ) {
        self.partial_with_presentation(api_message_id, content, presentation);
    }
    fn on_presentation_update(
        &self,
        presentation: mainframe_types::transcript_presentation::PresentationUpdate,
    ) {
        self.update_presentation(presentation);
    }
    fn on_effective_permission_mode(&self, auto_refused: bool) {
        self.handle_effective_permission_mode(auto_refused);
    }

    fn on_init(&self, session_id: &str) {
        self.handle_init(session_id);
    }
    fn on_message(&self, content: Vec<MessageContent>, metadata: Option<MessageMetadata>) {
        self.handle_message(content, metadata, None);
    }
    fn on_tool_result(&self, content: Vec<MessageContent>, vendor_id: Option<String>) {
        self.handle_tool_result(content, vendor_id);
    }
    fn on_permission(&self, request: ControlRequest) {
        self.handle_permission(request);
    }
    fn on_permission_cancelled(&self, request_id: &str) {
        self.handle_permission_cancelled(request_id);
    }
    fn on_result(&self, data: SessionResult) {
        self.forget_live_compaction();
        self.handle_result(data);
    }
    fn on_queued_processed(&self, uuid: &str) {
        self.handle_queued_processed(uuid);
    }
    fn on_quiescent(&self) {
        self.shared.wake_quiescent_queue(&self.chat_id);
    }
    fn on_force_stopping(&self) {
        self.force_stopping.store(true, Ordering::Relaxed);
    }

    fn on_exit(&self, _code: Option<i32>) {
        self.forget_live_compaction();
        self.handle_exit(_code);
    }
    fn on_error(&self, error: mainframe_adapter_api::AdapterError) {
        self.handle_error(error);
    }
    fn on_compact(&self, vendor_id: Option<&str>) {
        self.handle_compact(vendor_id);
    }
    fn on_compact_start(&self) {
        self.handle_compact_start();
    }
    fn on_compact_reset(&self) {
        self.handle_compact_reset();
    }
    fn on_notice(&self, notice: mainframe_types::acp::update::Notice) {
        self.handle_notice(notice);
    }
    fn on_context_usage(&self, usage: ContextUsage) {
        self.handle_context_usage(usage);
    }
    fn on_plan_file(&self, file_path: &str) {
        self.handle_plan_file(file_path);
    }
    fn on_skill_file(&self, entry: SkillFileEntry) {
        self.handle_skill_file(entry);
    }
    fn on_todo_update(&self, todos: Vec<TodoItem>) {
        self.handle_todo_update(todos);
    }
    fn on_pr_detected(&self, pr: DetectedPr) {
        self.handle_pr_detected(pr);
    }
    fn on_stop_hook_status(&self, status: Option<&str>) {
        self.handle_stop_hook_status(status);
    }
    fn on_cli_message(&self, text: &str) {
        self.handle_cli_message(text);
    }
    fn on_skill_loaded(&self, entry: mainframe_adapter_api::LoadedSkill) {
        self.handle_skill_loaded(entry);
    }
    fn on_subagent_child(&self, parent_tool_use_id: &str, blocks: Vec<MessageContent>) {
        self.handle_subagent_child(parent_tool_use_id, blocks);
    }
    fn on_subagent_facts(&self, tool_use_id: &str, facts: serde_json::Value) {
        self.handle_subagent_facts(tool_use_id, facts);
    }
    fn on_subagent_record(
        &self,
        parent: &str,
        uuid: &str,
        is_user: bool,
        blocks: Vec<MessageContent>,
    ) {
        self.append_timed_children(parent, blocks, Some((uuid, is_user)));
    }

    fn on_trust_required(&self, project_path: &str) {
        self.handle_trust_required(project_path);
    }
    fn on_provider_quota(&self, adapter_id: &str, quota: ProviderQuota) {
        self.handle_provider_quota(adapter_id, quota);
    }
    fn on_available_commands(&self, commands: Vec<mainframe_types::command::ProviderCommand>) {
        self.handle_available_commands(commands);
    }
    fn on_api_retry(&self, attempt: i64, reason: Option<String>) {
        self.handle_api_retry(attempt, reason);
    }
    fn on_html_stream(&self, event: mainframe_adapter_api::adapter::HtmlStreamEvent) {
        let live = &self.shared.live_html;
        if live.apply(&self.chat_id, self.session_key(), event) {
            self.announce_live_html();
        }
    }
    fn on_message_partial(&self, api_message_id: &str, content: Vec<MessageContent>) {
        self.handle_message_partial(api_message_id, content);
    }
    fn on_attention_request(&self, message: &str) {
        self.handle_attention_request(message);
    }
    fn on_artifact_published(&self, url: &str) {
        // Global, not chat-scoped: a preview tab can belong to any chat's workspace.
        self.shared.emit(DaemonEvent::ArtifactPublished {
            url: url.to_string(),
        });
    }
}
