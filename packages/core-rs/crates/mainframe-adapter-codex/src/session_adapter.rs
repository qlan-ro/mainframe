use super::*;
use mainframe_adapter_api::{HistoryPageFuture, WindowRequest, adapter::QueuedWriteCheck};
use tracing::Instrument as _;
impl AdapterSession for CodexSession {
    fn supports_native_compaction(&self) -> bool {
        true
    }
    fn remember_compaction_boundary(&self, vendor_id: &str) {
        self.state
            .lock_recover()
            .compact_item_ids
            .insert(vendor_id.to_owned());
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
    fn native_compact(
        &self,
        request: mainframe_adapter_api::idle_compaction::NativeCompactionRequest,
    ) -> BoxFuture<
        '_,
        Result<mainframe_adapter_api::idle_compaction::CompactionMetadata, AdapterError>,
    > {
        Box::pin(async move {
            self.touch_activity();
            let result = self.compact_idle(request).await;
            self.touch_activity();
            result
        })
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
            self.send_message_inner(message, images, uuid)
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
        Box::pin((async move { self.respond_inner(&response) }).instrument(self.span.clone()))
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
    fn applied_effort(&self) -> Option<mainframe_types::adapter::EffortLevel> {
        self.state.lock_recover().applied_effort
    }
    fn send_command(
        &self,
        _command: String,
        _args: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        tracing::warn!(session_id = %self.id, "sendCommand not supported");
        Box::pin(async { Ok(()) })
    }
    fn send_queued_command(
        &self,
        _command: String,
        _args: Option<String>,
        _uuid: String,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async {
            Err(AdapterError::DeliveryRejected(
                "Codex does not support this command".into(),
            ))
        })
    }

    fn get_context_files(&self) -> ContextFiles {
        crate::context_files::collect_codex_context_files(&self.project_path)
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

    fn history_dependencies(&self) -> Option<Vec<mainframe_adapter_api::HistoryDependency>> {
        self.history_dependencies.lock_recover().clone()
    }

    fn history_state(&self) -> serde_json::Value {
        self.history_state.lock_recover().clone()
    }
    fn validate_history_state<'a>(&'a self, state: &'a serde_json::Value) -> BoxFuture<'a, bool> {
        Box::pin(crate::thread_registry::metadata_matches(state))
    }

    fn history_sources(&self) -> BoxFuture<'_, Vec<std::path::PathBuf>> {
        Box::pin((self.history_sources_inner()).instrument(self.span.clone()))
    }
    fn load_scan_records<'a>(
        &'a self,
        _canonical: Option<&'a [ChatMessage]>,
    ) -> BoxFuture<'a, Result<std::borrow::Cow<'a, [ChatMessage]>, AdapterError>> {
        Box::pin(
            async {
                self.load_scan_records_inner()
                    .await
                    .map(std::borrow::Cow::Owned)
            }
            .instrument(self.span.clone()),
        )
    }

    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        Box::pin((async { Ok(Vec::new()) }).instrument(self.span.clone()))
    }

    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        Box::pin((async { Ok(Vec::new()) }).instrument(self.span.clone()))
    }
    fn stop_background_task(
        &self,
        _task_id: String,
    ) -> BoxFuture<'_, Result<StopBackgroundTaskResult, AdapterError>> {
        Box::pin(super::history::unsupported_stop().instrument(self.span.clone()))
    }
}
