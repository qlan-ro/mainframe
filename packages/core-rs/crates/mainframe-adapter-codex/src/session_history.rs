use super::*;
use crate::transcript::locate_codex_transcript;
use mainframe_types::transcript::TranscriptLocation;
use std::path::PathBuf;

impl CodexSession {
    pub(super) async fn executable(&self) -> String {
        let spawned = self.history_executable.lock_recover().clone();
        match spawned {
            Some(executable) => executable,
            None => self.cli.executable().await,
        }
    }

    pub(super) async fn validate_registry_state(&self, state: &serde_json::Value) -> bool {
        let deps = self
            .scan_deps
            .lock_recover()
            .as_ref()
            .map(|deps| deps.registry.clone());
        crate::thread_registry::metadata_matches_with(state, deps).await
    }

    pub(super) async fn history_sources_inner(&self) -> Vec<PathBuf> {
        let thread_id = match self.resolve_target(false).await {
            ThreadTarget::Resume(id) => id,
            ThreadTarget::Fork { source_id, .. } => source_id,
            ThreadTarget::Start => return Vec::new(),
        };
        match self.locate_history_transcript(&thread_id).await {
            Some(TranscriptLocation::Present(path)) => vec![PathBuf::from(path)],
            _ => Vec::new(),
        }
    }
    pub(super) async fn load_history_inner(&self) -> Result<Vec<ChatMessage>, AdapterError> {
        *self.history_dependencies.lock_recover() = None;
        *self.history_state.lock_recover() = serde_json::Value::Null;
        let (read_thread_id, turn_cap) = match self.resolve_target(false).await {
            ThreadTarget::Resume(id) => (id, None),
            ThreadTarget::Fork {
                source_id,
                last_turn_id,
            } => (source_id, last_turn_id),
            ThreadTarget::Start => return Ok(Vec::new()),
        };
        let executable = self.executable().await;
        let temp = match spawn_temp_app_server(
            &executable,
            Some(Path::new(&self.project_path)),
            true,
            self.resolved_path.as_str(),
            self.codex_home.as_deref(),
        )
        .await
        {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!(error = %err, thread_id = %read_thread_id, "failed to load history");
                return Ok(Vec::new());
            }
        };

        let deps = self.scan_deps.lock_recover().clone();
        let result = load_history_inner(
            &temp,
            &read_thread_id,
            &executable,
            self.codex_home.as_deref(),
            turn_cap.as_deref(),
            deps.as_ref(),
        )
        .await;
        temp.close();
        match result {
            Ok(loaded) => {
                *self.history_dependencies.lock_recover() = loaded.dependencies;
                *self.history_state.lock_recover() = loaded.state;
                Ok(loaded.messages)
            }
            Err(error) => self.history_read_failed(&read_thread_id, error).await,
        }
    }
    /// The steps of the sub-agent whose card is `card_id`, which the chat's
    /// history nests under that card.
    pub(super) async fn load_subagent_history_inner(
        &self,
        card_id: &str,
    ) -> Result<Arc<Vec<ChatMessage>>, AdapterError> {
        let history = self.load_history_inner().await?;
        let steps = crate::presentation_history::card_steps(history, card_id);
        if steps.is_empty() {
            return Err(AdapterError::Unavailable(
                "Sub-agent transcript is unavailable",
            ));
        }
        Ok(Arc::new(steps))
    }
    /// A failed read is "deleted" only when the rollout is confirmed missing.
    async fn history_read_failed(
        &self,
        thread_id: &str,
        error: AdapterError,
    ) -> Result<Vec<ChatMessage>, AdapterError> {
        tracing::warn!("Codex history read failed");
        match self.locate_history_transcript(thread_id).await {
            Some(TranscriptLocation::Missing) => Ok(Vec::new()),
            _ => Err(error),
        }
    }
    async fn locate_history_transcript(&self, thread_id: &str) -> Option<TranscriptLocation> {
        let scan = self.scan_deps.lock_recover().clone();
        let lookup = |ids: &[String]| {
            lookup_agent_metadata_with(ids, scan.as_ref().map(|deps| &deps.registry))
        };
        let deps = crate::transcript::CodexTranscriptDeps {
            lookup: Some(&lookup),
            sessions_root: scan
                .as_ref()
                .and_then(|deps| deps.rollout.sessions_root.clone()),
        };
        locate_codex_transcript(thread_id, Some(&deps)).await
    }
    /// [`load_history_window_inner`](Self::load_history_window_inner) in the
    /// session's span, as the adapter trait returns it.
    pub(super) fn history_window_future<'a>(
        &'a self,
        req: mainframe_adapter_api::WindowRequest<'a>,
    ) -> mainframe_adapter_api::HistoryPageFuture<'a> {
        use tracing::Instrument as _;
        Box::pin(
            self.load_history_window_inner(req)
                .instrument(self.span.clone()),
        )
    }
    /// [`will_page_history_inner`](Self::will_page_history_inner) in the session's span.
    pub(super) fn will_page_future(&self) -> mainframe_adapter_api::BoxFuture<'_, bool> {
        use tracing::Instrument as _;
        Box::pin(self.will_page_history_inner().instrument(self.span.clone()))
    }
    /// The checks [`load_history_window_inner`] starts with, without starting
    /// an app-server: a thread to resume (not a fork that has not sent, not a
    /// thread never started) and a CLI not known to lack the method.
    pub(super) async fn will_page_history_inner(&self) -> bool {
        let executable = self.executable().await;
        !crate::history_page::known_to_lack(&executable)
            && matches!(self.resolve_target(false).await, ThreadTarget::Resume(_))
    }
    /// The newest turns through `thread/turns/list`, or `None` when this
    /// session cannot be paged (a fork that has not sent, a thread that is not
    /// yet started, or a CLI without the method).
    pub(super) async fn load_history_window_inner(
        &self,
        req: mainframe_adapter_api::WindowRequest<'_>,
    ) -> Result<Option<mainframe_adapter_api::HistoryPage>, AdapterError> {
        let ThreadTarget::Resume(thread_id) = self.resolve_target(false).await else {
            return Ok(None);
        };
        let executable = self.executable().await;
        if crate::history_page::known_to_lack(&executable) {
            return Ok(None);
        }
        let temp = match spawn_temp_app_server(
            &executable,
            Some(Path::new(&self.project_path)),
            true,
            self.resolved_path.as_str(),
            self.codex_home.as_deref(),
        )
        .await
        {
            Ok(client) => client,
            Err(err) => {
                tracing::warn!(error = %err, thread_id = %thread_id, "failed to page history");
                return Ok(None);
            }
        };
        let deps = self.scan_deps.lock_recover().clone();
        let window = crate::history_page::load_window(
            &temp,
            &executable,
            &thread_id,
            req,
            deps.as_ref(),
            self.codex_home.as_deref(),
        )
        .await;
        temp.close();
        window
    }
    pub(super) async fn load_scan_records_inner(&self) -> Result<Vec<ChatMessage>, AdapterError> {
        let Some(thread_id) = self.resume_thread_id.clone() else {
            return Ok(Vec::new());
        };
        let deps = self.scan_deps.lock_recover().clone();
        match rollout_scan_records(&thread_id, deps.as_ref()).await {
            Some(records) => Ok(records),
            None => {
                tracing::debug!(
                    thread_id,
                    "no rollout for PR scan; falling back to complete history"
                );
                self.load_history().await
            }
        }
    }
}

pub(super) async fn rollout_scan_records(
    thread_id: &str,
    deps: Option<&CodexScanDeps>,
) -> Option<Vec<ChatMessage>> {
    let thread_ids = [thread_id.to_string()];
    let meta = lookup_agent_metadata_with(&thread_ids, deps.map(|d| &d.registry));
    let rollout_path = meta.get(thread_id)?.rollout_path.clone()?;
    crate::rollout_turns::read_rollout_history(&rollout_path, thread_id, deps.map(|d| &d.rollout))
        .await
}
