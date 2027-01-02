use super::*;
use mainframe_adapter_api::idle_compaction::{CompactionMetadata, NativeCompactionRequest};
use mainframe_adapter_api::{HistoryPageFuture, WindowRequest, adapter::QueuedWriteCheck};
use tracing::Instrument as _;
impl AdapterSession for CodexSession {
    fn supports_native_compaction(&self) -> bool {
        true
    }
    fn remember_compaction_boundary(&self, vendor_id: &str) {
        self.state.lock_recover().remember_compaction(vendor_id);
    }
    fn ready_for_input(&self) -> bool {
        self.state.lock_recover().maintenance.ready()
    }
    fn turn_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        self.state.lock_recover().turn_quiescence()
    }
    fn input_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        self.state.lock_recover().input_quiescence()
    }
    fn work_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        self.state.lock_recover().work_quiescence()
    }
    fn runs_terminal(&self) -> bool {
        !self.state.lock_recover().live_terminals.is_empty()
    }
    fn native_compact(
        &self,
        request: NativeCompactionRequest,
    ) -> BoxFuture<'_, Result<CompactionMetadata, AdapterError>> {
        Box::pin(async move {
            self.touch_activity();
            let result = self.compact_idle(request).await;
            self.touch_activity();
            result
        })
    }
    fn effective_permission_mode(&self) -> Option<mainframe_types::settings::PermissionMode> {
        self.running_mode()
    }
    fn id(&self) -> &str {
        &self.id
    }
    fn adapter_id(&self) -> &str {
        "codex"
    }
    fn project_path(&self) -> &str {
        &self.project_path
    }
    fn is_spawned(&self) -> bool {
        self.client
            .lock_recover()
            .as_ref()
            .is_some_and(|client| !client.is_closing())
    }
    fn is_closing(&self) -> bool {
        self.client
            .lock_recover()
            .as_ref()
            .is_some_and(|client| client.is_closing())
    }
    fn last_activity_at(&self) -> Option<i64> {
        Some(self.last_activity_ms.load(Ordering::SeqCst))
    }
    fn turn_is_stalled(&self, now_ms: i64) -> bool {
        self.stalled_at(now_ms)
    }
    fn try_reserve_idle_close(&self, idle_before: i64) -> bool {
        let intake = self.idle_intake.lock_recover().clone();
        intake.reserve(|| {
            self.last_activity_ms.load(Ordering::SeqCst) < idle_before
                && !self.blocks_idle_offload()
        })
    }
    fn blocks_idle_offload(&self) -> bool {
        self.config.lock_recover().no_persistence
            || self
                .approval_handler
                .lock_recover()
                .as_ref()
                .is_some_and(|handler| handler.has_pending())
            || self.state.lock_recover().blocks_idle_offload()
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        if !self.is_spawned() {
            return None;
        }
        let chat_id = self
            .state
            .lock_recover()
            .thread_id
            .clone()
            .unwrap_or_default();
        Some(AdapterProcess {
            id: self.id.clone(),
            adapter_id: "codex".to_string(),
            chat_id,
            pid: self.pid.load(Ordering::SeqCst),
            status: *self.status.lock_recover(),
            project_path: self.project_path.clone(),
            model: self.config.lock_recover().model.clone(),
        })
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        Box::pin(
            self.spawn_inner(options, sink, false)
                .instrument(self.span.clone()),
        )
    }
    fn spawn_on_open(
        &self,
        options: SessionSpawnOptions,
        sink: Arc<dyn SessionSink>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        Box::pin(
            self.spawn_inner(Some(options), Some(sink), true)
                .instrument(self.span.clone()),
        )
    }
    fn send_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            self.send_message_inner(message, images, None, uuid)
                .instrument(self.span.clone()),
        )
    }
    fn send_skill_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        skill: mainframe_types::skill::SkillInvocation,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            self.send_message_inner(message, images, Some(skill), uuid)
                .instrument(self.span.clone()),
        )
    }
    fn guard_queued_write(&self, uuid: String, check: QueuedWriteCheck) -> bool {
        self.queued_write_guards.lock_recover().insert(uuid, check);
        true
    }
    fn clear_queued_write_guard(&self, uuid: &str) {
        self.queued_write_guards.lock_recover().remove(uuid);
    }
    fn supports_steer(&self) -> bool {
        true
    }
    fn supports_replay_ack(&self) -> bool {
        true
    }
    fn steer(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.steer_future(message, images, uuid)
    }
    fn cancel_queued_message(&self, _uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin((async { Ok(false) }).instrument(self.span.clone()))
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((self.kill_inner()).instrument(self.span.clone()))
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { self.interrupt_with_outcome().await.map(|_| ()) })
    }

    fn interrupt_with_outcome(
        &self,
    ) -> BoxFuture<'_, Result<mainframe_types::adapter::InterruptOutcome, AdapterError>> {
        Box::pin(self.interrupt_inner().instrument(self.span.clone()))
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (async move {
                if self.answer_finished_plan(&response).await? {
                    return Ok(());
                }
                self.respond_inner(&response)
            })
            .instrument(self.span.clone()),
        )
    }

    fn effective_model(&self) -> BoxFuture<'_, Option<String>> {
        Box::pin((self.read_effective_model()).instrument(self.span.clone()))
    }
    fn set_model(&self, model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (async move {
                let model = match model::explicit_model(Some(&model)) {
                    Some(model) => model,
                    None => self.configured_cli_model().await?,
                };
                self.config.lock_recover().model = Some(model);
                Ok(())
            })
            .instrument(self.span.clone()),
        )
    }
    fn set_permission_mode(&self, mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (async move {
                self.config.lock_recover().permission_mode = mode;
                Ok(())
            })
            .instrument(self.span.clone()),
        )
    }
    fn set_plan_mode(&self, on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (async move {
                self.config.lock_recover().plan_mode = on;
                Ok(())
            })
            .instrument(self.span.clone()),
        )
    }

    fn apply_tuning(&self, tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (async move {
                self.config.lock_recover().tuning = Some(tuning);
                Ok(())
            })
            .instrument(self.span.clone()),
        )
    }
    fn effort(&self) -> mainframe_types::model_choice::SessionEffort {
        self.read_effort()
    }

    fn get_context_files(&self) -> ContextFiles {
        collect_context_files(&self.project_path, self.codex_home.as_deref())
    }

    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin((self.load_history_inner()).instrument(self.span.clone()))
    }

    fn load_history_window<'a>(&'a self, req: WindowRequest<'a>) -> HistoryPageFuture<'a> {
        self.history_window_future(req)
    }
    fn will_page_history(&self) -> BoxFuture<'_, bool> {
        self.will_page_future()
    }

    fn load_subagent_history(
        &self,
        agent_id: String,
    ) -> BoxFuture<'_, Result<Arc<Vec<ChatMessage>>, AdapterError>> {
        let steps = async move { self.load_subagent_history_inner(&agent_id).await };
        Box::pin(steps.instrument(self.span.clone()))
    }
    fn history_dependencies(&self) -> Option<Vec<mainframe_adapter_api::HistoryDependency>> {
        self.history_dependencies.lock_recover().clone()
    }

    fn history_state(&self) -> serde_json::Value {
        self.history_state.lock_recover().clone()
    }
    fn validate_history_state<'a>(&'a self, state: &'a serde_json::Value) -> BoxFuture<'a, bool> {
        Box::pin(self.validate_registry_state(state))
    }

    fn history_sources(&self) -> BoxFuture<'_, Vec<std::path::PathBuf>> {
        Box::pin((self.history_sources_inner()).instrument(self.span.clone()))
    }
    fn load_scan_records<'a>(
        &'a self,
        _canonical: Option<&'a [ChatMessage]>,
    ) -> BoxFuture<'a, Result<std::borrow::Cow<'a, [ChatMessage]>, AdapterError>> {
        let records = async { self.load_scan_records_inner().await.map(Into::into) };
        Box::pin(records.instrument(self.span.clone()))
    }

    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        Box::pin((async { Ok(Vec::new()) }).instrument(self.span.clone()))
    }

    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        Box::pin((async { Ok(Vec::new()) }).instrument(self.span.clone()))
    }
}
