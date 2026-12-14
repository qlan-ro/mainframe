use super::*;
use tracing::Instrument as _;
impl AdapterSession for ClaudeSession {
    fn supports_native_compaction(&self) -> bool {
        self.compaction_start.lock_recover().reports_lifecycle()
    }
    fn cache_classification(&self) -> mainframe_adapter_api::idle_compaction::CacheClassification {
        self.cache_evidence.lock_recover().classification
    }
    fn ready_for_input(&self) -> bool {
        self.maintenance.ready()
    }
    fn turn_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        self.quiescence.lock_recover().turn_quiescence()
    }

    fn input_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        let now = std::time::Instant::now();
        self.quiescence.lock_recover().status(now)
    }

    fn work_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        let now = std::time::Instant::now();
        self.quiescence.lock_recover().work_status(now)
    }
    fn native_compact(
        &self,
        request: mainframe_adapter_api::idle_compaction::NativeCompactionRequest,
    ) -> BoxFuture<
        '_,
        Result<mainframe_adapter_api::idle_compaction::CompactionMetadata, AdapterError>,
    > {
        Box::pin(self.compact_idle(request))
    }
    fn id(&self) -> &str {
        &self.id
    }
    fn adapter_id(&self) -> &str {
        "claude"
    }
    fn project_path(&self) -> &str {
        &self.project_path
    }
    fn effective_permission_mode(&self) -> Option<PermissionMode> {
        self.permission_report.lock_recover().effective
    }
    fn is_spawned(&self) -> bool {
        ClaudeSession::is_spawned(self)
    }
    fn supports_replay_ack(&self) -> bool {
        true
    }
    fn last_activity_at(&self) -> Option<i64> {
        Some(ClaudeSession::last_activity_at(self))
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        let options = options.unwrap_or(SessionSpawnOptions {
            model: None,
            permission_mode: None,
            plan_mode: None,
            executable_path: None,
            system_prompt: None,
            tuning: None,
            small_fast_model: None,
            default_model: None,
            no_persistence: None,
            orchestration_mcp: None,
        });
        Box::pin((ClaudeSession::spawn(self, options, sink)).instrument(self.span.clone()))
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::kill(self)).instrument(self.span.clone()))
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        ClaudeSession::get_process_info(self)
    }
    fn send_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (ClaudeSession::send_message(self, message, images, uuid))
                .instrument(self.span.clone()),
        )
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
        Box::pin(
            self.write_steer(message, images, uuid, false)
                .instrument(self.span.clone()),
        )
    }
    fn steer_task_result(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            self.write_steer(message, images, uuid, true)
                .instrument(self.span.clone()),
        )
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (ClaudeSession::respond_to_permission(self, response)).instrument(self.span.clone()),
        )
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::interrupt(self)).instrument(self.span.clone()))
    }
    fn interrupt_foreground(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::interrupt_foreground(self)).instrument(self.span.clone()))
    }
    fn model_requires_restart(&self, model: &str) -> bool {
        let current = self.chosen_model.lock_recover();
        cliproxy::requires_restart(self.is_endpoint_session(), current.as_deref(), model)
    }
    fn effective_model(&self) -> BoxFuture<'_, Option<String>> {
        Box::pin(self.read_effective_model().instrument(self.span.clone()))
    }
    fn set_model(&self, model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::set_model(self, model)).instrument(self.span.clone()))
    }
    fn set_permission_mode(&self, mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::set_permission_mode(self, mode)).instrument(self.span.clone()))
    }
    fn set_plan_mode(&self, on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::set_plan_mode(self, on)).instrument(self.span.clone()))
    }
    fn send_command(
        &self,
        command: String,
        args: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(
            (ClaudeSession::send_command(self, command, args.unwrap_or_default()))
                .instrument(self.span.clone()),
        )
    }
    fn acknowledges_queued_input_by_echo(&self) -> bool {
        true
    }
    fn guard_queued_write(
        &self,
        uuid: String,
        should_write: mainframe_adapter_api::adapter::QueuedWriteCheck,
    ) -> bool {
        self.queued_write_guards
            .lock_recover()
            .insert(uuid, should_write);
        true
    }
    fn clear_queued_write_guard(&self, uuid: &str) {
        self.queued_write_guards.lock_recover().remove(uuid);
    }
    fn send_queued_command(
        &self,
        command: String,
        args: Option<String>,
        uuid: String,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async move {
            self.write_command(&command, &args.unwrap_or_default(), Some(&uuid), false)
        })
    }
    fn cancel_queued_message(&self, uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin((ClaudeSession::cancel_queued_message(self, uuid)).instrument(self.span.clone()))
    }
    fn get_context_files(&self) -> ContextFiles {
        ClaudeSession::get_context_files(self)
    }
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin((ClaudeSession::load_history(self)).instrument(self.span.clone()))
    }
    fn load_history_window<'a>(
        &'a self,
        req: mainframe_adapter_api::WindowRequest<'a>,
    ) -> mainframe_adapter_api::HistoryPageFuture<'a> {
        Box::pin(ClaudeSession::load_history_window(self, req).instrument(self.span.clone()))
    }
    fn will_page_history(&self) -> BoxFuture<'_, bool> {
        Box::pin(ClaudeSession::will_page_history(self).instrument(self.span.clone()))
    }
    fn load_history_background(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin((ClaudeSession::load_history_background(self)).instrument(self.span.clone()))
    }
    fn load_subagent_history(
        &self,
        agent_id: String,
    ) -> BoxFuture<'_, Result<std::sync::Arc<Vec<ChatMessage>>, AdapterError>> {
        Box::pin(async move {
            let (_, _, discovery) = self
                .discover_history()
                .await
                .ok_or(AdapterError::Unavailable("Claude history is unavailable"))?;
            crate::history::run_history_worker(move || {
                crate::history::load_child(discovery, &agent_id)
            })
            .await?
        })
    }
    fn history_sources(&self) -> BoxFuture<'_, Vec<std::path::PathBuf>> {
        Box::pin((ClaudeSession::history_sources(self)).instrument(self.span.clone()))
    }
    fn take_history_files(&self) -> Option<mainframe_adapter_api::CollectedHistoryFiles> {
        self.history_files.lock_recover().take()
    }
    fn peek_history_files(&self) -> Option<mainframe_adapter_api::CollectedHistoryFiles> {
        self.history_files.lock_recover().clone()
    }
    fn restore_history_files(&self, files: mainframe_adapter_api::CollectedHistoryFiles) {
        *self.history_files.lock_recover() = Some(files);
    }
    fn scan_history_files(
        &self,
        collected: Option<mainframe_adapter_api::CollectedHistoryFiles>,
    ) -> BoxFuture<'_, Result<mainframe_adapter_api::HistoryFiles, AdapterError>> {
        Box::pin(async move {
            let collected = match collected {
                Some(files) if files.sources.is_some() => {
                    let current = match self.discover_history().await {
                        Some((_, _, sources)) if sources.complete => {
                            let parents: Vec<_> = sources.parent_files().cloned().collect();
                            crate::history::source_stamps(&parents).await
                        }
                        _ => None,
                    };
                    (files.sources == current).then_some(files)
                }
                _ => None,
            };
            let files = match collected {
                Some(files) => files,
                None => self.read_history(false).await?.1,
            };
            let project = self.project_path.clone();
            crate::history::run_history_worker(move || {
                let skills = files
                    .skill_names
                    .into_iter()
                    .filter_map(|display_name| {
                        Some(SkillFileEntry {
                            path: crate::skill_path::resolve_skill_path(
                                Some(&project),
                                &display_name,
                                None,
                            )?,
                            display_name,
                        })
                    })
                    .collect();
                mainframe_adapter_api::HistoryFiles {
                    plans: files.plans,
                    skills,
                }
            })
            .await
        })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        Box::pin((ClaudeSession::extract_plan_files(self)).instrument(self.span.clone()))
    }
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        Box::pin((ClaudeSession::extract_skill_files(self)).instrument(self.span.clone()))
    }
    fn stop_background_task(
        &self,
        task_id: String,
    ) -> BoxFuture<'_, Result<StopBackgroundTaskResult, AdapterError>> {
        Box::pin((ClaudeSession::stop_background_task(self, task_id)).instrument(self.span.clone()))
    }
    fn effort(&self) -> mainframe_types::model_choice::SessionEffort {
        let applied = *self.applied_effort.lock_recover();
        mainframe_types::model_choice::SessionEffort {
            model: self.chosen_model.lock_recover().clone(),
            applied,
            next: applied.filter(|_| self.stdin_tx.lock_recover().is_some()),
        }
    }
    fn apply_tuning(&self, tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin((ClaudeSession::apply_tuning(self, tuning)).instrument(self.span.clone()))
    }
}
