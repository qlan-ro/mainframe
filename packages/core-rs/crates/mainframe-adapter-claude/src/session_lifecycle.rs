use super::*;
impl ClaudeSession {
    pub(crate) fn process_exited(&self, sink: &dyn SessionSink) {
        *self.permission_report.lock_recover() = PermissionReport::default();
        self.maintenance.finish(false);
        *self.quiescence.lock_recover() = Default::default();
        *self.cache_evidence.lock_recover() = Default::default();
        let mut state = self.state();
        state.active_stop_hooks.clear();
        state.presentation.invalidate(sink);
        state.child = None;
        drop(state);
        *self.stdin_tx.lock_recover() = None;
    }
    pub async fn kill(&self) -> Result<(), AdapterError> {
        self.maintenance.finish(false);
        *self.cache_evidence.lock_recover() = Default::default();
        self.state().presentation.invalidate(&NullSink);
        let child = self.state().child.clone();
        let Some(child) = child else { return Ok(()) };

        child.signal(Signal::Term);
        tokio::select! {
            _ = child.wait_closed() => {}
            _ = tokio::time::sleep(Duration::from_millis(3000)) => {
                if !child.exited() {
                    child.signal(Signal::Kill);
                }
                let closed = tokio::time::timeout(Duration::from_secs(2), child.wait_closed());
                if closed.await.is_err() {
                    tracing::warn!(session_id = %self.id, "child did not close after termination");
                }
            }
        }
        self.state().child = None;
        self.control.drain_all_as_failed();
        tracing::debug!(session_id = %self.id, "claude session killed");
        Ok(())
    }
    pub async fn interrupt(&self) -> Result<(), AdapterError> {
        if self.maintenance.suppressing() {
            self.maintenance.timeout();
        }
        let sink = self.permission_report.lock_recover().sink.clone();
        let sink = sink.and_then(|sink| sink.upgrade());
        self.state()
            .presentation
            .cancel(sink.as_deref().unwrap_or(&NullSink));
        let child = self.state().child.clone();
        let Some(child) = child else { return Ok(()) };

        self.install_interrupt_timer(child);
        let stdin = self.stdin_clone();
        self.send_control(stdin.as_ref(), &json!({ "subtype": "interrupt" }));
        let task_ids: Vec<String> = self
            .state()
            .active_tasks
            .iter()
            .filter(|(_, task)| !task.completed)
            .map(|(id, _)| id.clone())
            .collect();
        for task_id in &task_ids {
            self.send_control(
                stdin.as_ref(),
                &json!({ "subtype": "stop_task", "task_id": task_id }),
            );
        }
        self.state().active_tasks.retain(|_, task| task.completed);
        Ok(())
    }
    fn install_interrupt_timer(&self, child_for_timer: ChildHandle) {
        let state = self.state.clone();
        let session_id = self.id.clone();
        let mut current = self.state();
        let handle = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(10_000)).await;
            let mut st = state.lock_recover();
            let timer_id = st.interrupt_timer.as_ref().map(|timer| timer.id());
            if timer_id != Some(tokio::task::id()) {
                return;
            }
            st.interrupt_timer = None;
            let same = st
                .child
                .as_ref()
                .is_some_and(|c| Arc::ptr_eq(&c.exited, &child_for_timer.exited));
            if same && !child_for_timer.exited() {
                tracing::warn!(
                    session_id = %session_id,
                    "protocol interrupt timed out, sending SIGINT fallback"
                );
                child_for_timer.signal(Signal::Int);
            }
        });
        if let Some(previous) = current.interrupt_timer.replace(handle) {
            previous.abort();
        }
    }
    pub(crate) fn clear_interrupt_timer(&self) {
        if let Some(h) = self.state().interrupt_timer.take() {
            h.abort();
        }
    }
    pub(crate) fn request_context_usage(&self) {
        if self.state().child.is_none() {
            return;
        }
        let stdin = self.stdin_clone();
        self.send_control(stdin.as_ref(), &json!({ "subtype": "get_context_usage" }));
    }
    /// Fire-and-forget control request: nothing awaits it, so a write failure
    /// is logged with the request's subtype rather than returned.
    pub(super) fn send_control(&self, stdin: Option<&StdinTx>, request: &serde_json::Value) {
        if let Err(error) = self.control.send(stdin, request) {
            tracing::warn!(
                session_id = %self.id,
                subtype = ?request.get("subtype").and_then(serde_json::Value::as_str),
                %error,
                "control_request not written"
            );
        }
    }
    pub fn get_context_files(&self) -> ContextFiles {
        collect_claude_context_files(&self.project_path, None)
    }
    pub(super) async fn resume_target(&self) -> crate::fork::ResumeTarget {
        let own_transcript_present = match (&self.resume_session_id, &self.fork_source) {
            (Some(id), Some(_)) => {
                crate::transcript::is_claude_transcript_present(
                    id,
                    &self.project_path,
                    self.session_file_path.as_deref(),
                )
                .await
            }
            _ => false,
        };
        crate::fork::resolve_resume(
            self.resume_session_id.as_deref(),
            own_transcript_present,
            self.fork_source.as_ref(),
        )
    }
    pub async fn load_history(&self) -> Result<Vec<ChatMessage>, AdapterError> {
        let (messages, files) = self.read_history(true).await?;
        *self.history_files.lock_recover() = Some(files);
        Ok(messages)
    }
    /// The newest whole turns of the history, read from the end of the main
    /// transcript, or `None` when the cut cannot be settled from the tail.
    pub async fn load_history_window(
        &self,
        req: mainframe_adapter_api::WindowRequest<'_>,
    ) -> Result<Option<mainframe_adapter_api::HistoryPage>, AdapterError> {
        let Some((id, _, discovered)) = self.discover_history().await else {
            return Ok(None);
        };
        crate::history::load_history_window(&id, &discovered, req).await
    }
    /// Whether [`load_history_window`](Self::load_history_window) would read
    /// from the end at all: one complete main transcript long enough for it.
    pub async fn will_page_history(&self) -> bool {
        match self.discover_history().await {
            Some((_, _, discovered)) => crate::history::history_window_eligible(&discovered).await,
            None => false,
        }
    }
    /// [`load_history`](Self::load_history) with a capped parse budget, for a
    /// refresh nobody is waiting on.
    pub async fn load_history_background(&self) -> Result<Vec<ChatMessage>, AdapterError> {
        let (messages, files) = match self.discover_history().await {
            Some((id, base, found)) => {
                crate::history::history_worker::load_discovered_history_as(
                    true, &id, &found, &base, true,
                )
                .await?
            }
            None => Default::default(),
        };
        *self.history_files.lock_recover() = Some(files);
        Ok(messages)
    }
    pub(super) async fn read_history(
        &self,
        messages: bool,
    ) -> Result<
        (
            Vec<ChatMessage>,
            mainframe_adapter_api::CollectedHistoryFiles,
        ),
        AdapterError,
    > {
        let Some((id, base, discovered)) = self.discover_history().await else {
            return Ok(Default::default());
        };
        crate::history::load_discovered_history(&id, &discovered, &base, messages).await
    }
    pub(super) async fn discover_history(
        &self,
    ) -> Option<(String, String, crate::history::DiscoveredFiles)> {
        let (id, base, discovered) = match self.resume_target().await {
            crate::fork::ResumeTarget::Own(id) => {
                let base =
                    crate::transcript::get_session_jsonl_path(&id, &self.project_path).project_dir;
                let found = crate::history::history_discovery::discover_indexed_session_files(
                    &id,
                    &self.project_path,
                    self.session_file_path.as_deref(),
                    self.history_index.as_deref(),
                )
                .await;
                (id, base, found)
            }
            crate::fork::ResumeTarget::Fork(path) => {
                let (session_id, dir) = fork_snapshot_lookup(&path, &self.fork_source);
                let found = crate::history::history_discovery::discover_indexed_files_in_dir(
                    &session_id,
                    &dir,
                    self.history_index.as_deref(),
                )
                .await;
                (session_id, dir, found)
            }
            crate::fork::ResumeTarget::Fresh => return None,
        };
        Some((id, base, discovered))
    }
    /// `load_history`'s own transcript files (main + subagent), resolved the
    /// same way — the history snapshot cache's freshness fingerprint
    /// (`mainframe_chat::history_cache`) is only as correct as this list, so
    /// it must mirror every branch `load_history` takes, not just the common
    /// one.
    pub async fn history_sources(&self) -> Vec<std::path::PathBuf> {
        let Some((_, _, discovered)) = self.discover_history().await else {
            return Vec::new();
        };
        if !discovered.complete {
            return Vec::new();
        }
        discovered
            .all_files
            .into_iter()
            .map(std::path::PathBuf::from)
            .collect()
    }
    pub async fn extract_plan_files(&self) -> Result<Vec<String>, AdapterError> {
        match self.resume_target().await {
            crate::fork::ResumeTarget::Own(id) => {
                crate::history::extract_plan_file_paths(
                    &id,
                    &self.project_path,
                    self.session_file_path.as_deref(),
                )
                .await
            }
            crate::fork::ResumeTarget::Fork(path) => {
                let (session_id, dir) = fork_snapshot_lookup(&path, &self.fork_source);
                crate::history::extract_plan_file_paths_in_dir(&session_id, &dir).await
            }
            crate::fork::ResumeTarget::Fresh => Ok(vec![]),
        }
    }
    pub async fn extract_skill_files(&self) -> Result<Vec<SkillFileEntry>, AdapterError> {
        match self.resume_target().await {
            crate::fork::ResumeTarget::Own(id) => {
                crate::history::extract_skill_file_paths(
                    &id,
                    &self.project_path,
                    self.session_file_path.as_deref(),
                )
                .await
            }
            crate::fork::ResumeTarget::Fork(path) => {
                let (session_id, dir) = fork_snapshot_lookup(&path, &self.fork_source);
                crate::history::extract_skill_file_paths_in_dir(
                    &session_id,
                    &dir,
                    &self.project_path,
                )
                .await
            }
            crate::fork::ResumeTarget::Fresh => Ok(vec![]),
        }
    }
}

pub(super) fn fork_snapshot_lookup(
    path: &str,
    fork_source: &Option<mainframe_types::adapter::ForkSource>,
) -> (String, String) {
    let session_id = fork_source
        .as_ref()
        .map(|f| f.source_session_id.clone())
        .unwrap_or_default();
    let dir = std::path::Path::new(path)
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    (session_id, dir)
}
