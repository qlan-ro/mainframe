use super::*;
use mainframe_types::model_choice::SessionEffort;
use mainframe_types::skill::SkillInvocation;
use std::path::PathBuf;

#[path = "session_history.rs"]
mod session_history;
pub use session_history::*;

#[path = "queued_input.rs"]
mod queued_input;
pub use queued_input::{FirstWrite, InputQuiescence, QueuedWriteCheck, QueuedWriteGuard};

/// A live adapter session, stored as `Arc<dyn AdapterSession>`. Everything
/// async returns a hand-rolled `BoxFuture`.
pub trait AdapterSession: Send + Sync {
    fn supports_native_compaction(&self) -> bool {
        false
    }
    fn cache_classification(&self) -> crate::idle_compaction::CacheClassification {
        crate::idle_compaction::CacheClassification::Unknown
    }
    fn remember_compaction_boundary(&self, _vendor_id: &str) {}
    fn ready_for_input(&self) -> bool {
        true
    }
    /// The release condition for a queued prompt; see [`InputQuiescence`].
    /// Steering ignores it.
    fn input_quiescence(&self) -> InputQuiescence {
        InputQuiescence::Quiet
    }
    fn turn_quiescence(&self) -> InputQuiescence {
        self.input_quiescence()
    }
    /// Also busy for work outliving a turn (a background shell, a Codex
    /// terminal) and its follow-up turn: a delegated task is done once quiet.
    fn work_quiescence(&self) -> InputQuiescence {
        self.input_quiescence()
    }
    fn native_compact(
        &self,
        _request: crate::idle_compaction::NativeCompactionRequest,
    ) -> BoxFuture<'_, Result<crate::idle_compaction::CompactionMetadata, AdapterError>> {
        Box::pin(async { Err(AdapterError::Unsupported("native compaction")) })
    }

    fn id(&self) -> &str;
    fn adapter_id(&self) -> &str;
    fn project_path(&self) -> &str;
    fn is_spawned(&self) -> bool;

    fn effective_permission_mode(&self) -> Option<mainframe_types::settings::PermissionMode> {
        None
    }
    /// The session is set to Auto, but its provider runs it in a mode that asks, or plans from one.
    fn auto_turned_down(&self) -> bool {
        false
    }
    /// A shutdown was requested, and the adapter still owns the departing session.
    fn is_closing(&self) -> bool {
        false
    }

    /// Whether the session acknowledges a queued message when the CLI
    /// processes it (`SessionSink::on_queued_processed`). `false` means the
    /// message is consumed on send, so the chat never tracks it as queued.
    fn supports_replay_ack(&self) -> bool {
        false
    }
    /// Epoch ms of the last protocol activity; `None` means the idle-eviction
    /// scanner treats the session as always active.
    fn last_activity_at(&self) -> Option<i64> {
        None
    }
    /// Commit an idle close after the caller has reserved external work.
    fn try_reserve_idle_close(&self, _idle_before: i64) -> bool {
        true
    }

    fn turn_is_stalled(&self, _now_ms: i64) -> bool {
        false
    }
    fn blocks_idle_offload(&self) -> bool {
        false
    }
    /// Whether [`AdapterSession::steer`] can fold a message into a running
    /// turn. Defaulted to `false`: an adapter without a steer mechanism keeps
    /// today's behavior, and agents queue instead (`not_steerable`).
    fn supports_steer(&self) -> bool {
        false
    }
    /// Delivers `message` into the active turn at its next tool boundary,
    /// never aborting in-flight tool calls.
    fn steer(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        let _ = (message, images, uuid);
        Box::pin(async { Err(AdapterError::Unsupported("steer a running turn")) })
    }

    fn steer_task_result(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.steer(message, images, uuid)
    }

    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>>;
    fn spawn_on_open(
        &self,
        options: SessionSpawnOptions,
        sink: Arc<dyn SessionSink>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        self.spawn(Some(options), Some(sink))
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>>;
    fn get_process_info(&self) -> Option<AdapterProcess>;
    fn send_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>>;
    /// [`Self::send_message`] that also runs `skill`, for an adapter whose
    /// skills provider reports `structured_invocation`. Any other adapter
    /// refuses, so the skill is never silently left out.
    fn send_skill_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        skill: SkillInvocation,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        let _ = (message, images, skill, uuid);
        Box::pin(async { Err(AdapterError::Unsupported("run a skill selection")) })
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>>;
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>>;
    fn interrupt_with_outcome(
        &self,
    ) -> BoxFuture<'_, Result<mainframe_types::adapter::InterruptOutcome, AdapterError>> {
        Box::pin(async {
            self.interrupt()
                .await
                .map(|()| mainframe_types::adapter::InterruptOutcome::Stopped)
        })
    }
    /// Stop the turn, leaving work that runs apart from it going. An adapter
    /// that cannot tell the two apart stops everything.
    fn interrupt_foreground(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.interrupt()
    }
    fn model_requires_restart(&self, _model: &str) -> bool {
        false
    }
    fn effective_model(&self) -> BoxFuture<'_, Option<String>> {
        Box::pin(async { None })
    }
    fn set_model(&self, model: String) -> BoxFuture<'_, Result<(), AdapterError>>;
    fn set_permission_mode(&self, mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>>;
    /// Why the running process can't take `mode`, known without asking it.
    fn permission_mode_refusal(&self, _mode: ExecutionMode) -> Option<AdapterError> {
        None
    }
    fn set_plan_mode(&self, on: bool) -> BoxFuture<'_, Result<(), AdapterError>>;
    /// Whether the runtime runs `/name` at the start of a message's text.
    fn reads_slash_commands(&self) -> bool {
        false
    }
    fn acknowledges_queued_input_by_echo(&self) -> bool {
        false
    }
    fn guard_queued_write(&self, _uuid: String, _should_write: QueuedWriteCheck) -> bool {
        false
    }
    fn clear_queued_write_guard(&self, _uuid: &str) {}
    fn cancel_queued_message(&self, uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>>;
    fn get_context_files(&self) -> ContextFiles;
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>>;
    /// `load_history` for a read nobody is waiting on (the turn-end refresh):
    /// an adapter may use fewer resources so a foreground load keeps priority.
    fn load_history_background(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        self.load_history()
    }
    /// The newest part of the history, read page by page (`req.turns` turns a
    /// page, newest first) until `req.enough` accepts the messages gathered so
    /// far or the transcript starts. The messages are converted together, so
    /// state that spans turns (a sub-agent opened in one turn and awaited in
    /// the next) resolves as in `load_history`. `Ok(None)` means the adapter
    /// cannot page this session, or cannot do it faithfully: the caller reads
    /// the whole history instead. A window is for the first resume reply only;
    /// nothing may treat it as the complete history.
    fn load_history_window<'a>(&'a self, _req: WindowRequest<'a>) -> HistoryPageFuture<'a> {
        Box::pin(async { Ok(None) })
    }
    /// Whether [`load_history_window`](Self::load_history_window) is expected
    /// to page this session rather than decline at once: the same cheap
    /// checks the window read starts with (file stats, the target thread),
    /// nothing read. `false` sends the caller to the whole history up front;
    /// `true` is no promise, since a read can still decline.
    fn will_page_history(&self) -> BoxFuture<'_, bool> {
        Box::pin(async { false })
    }
    fn load_subagent_history(
        &self,
        _agent_id: String,
    ) -> BoxFuture<'_, Result<std::sync::Arc<Vec<ChatMessage>>, AdapterError>> {
        Box::pin(async { Err(AdapterError::Unsupported("read sub-agent history")) })
    }
    // Codex overrides this because its PR scan reconstructs tool output from rollout files.
    fn load_scan_records<'a>(
        &'a self,
        canonical: Option<&'a [ChatMessage]>,
    ) -> BoxFuture<'a, Result<std::borrow::Cow<'a, [ChatMessage]>, AdapterError>> {
        Box::pin(async move {
            match canonical {
                Some(history) => Ok(std::borrow::Cow::Borrowed(history)),
                None => self.load_history().await.map(std::borrow::Cow::Owned),
            }
        })
    }
    fn take_history_files(&self) -> Option<crate::CollectedHistoryFiles> {
        None
    }
    /// The files the last `load_history` collected, left in place for
    /// `take_history_files`; the history snapshot stores a copy.
    fn peek_history_files(&self) -> Option<crate::CollectedHistoryFiles> {
        None
    }
    /// Hands back files a history snapshot stored, so a cache hit's scan can
    /// use them instead of reading the transcript. The scan still checks
    /// their stamps and reads again when they are stale.
    fn restore_history_files(&self, _files: crate::CollectedHistoryFiles) {}
    fn scan_history_files(
        &self,
        _collected: Option<crate::CollectedHistoryFiles>,
    ) -> BoxFuture<'_, Result<crate::HistoryFiles, AdapterError>> {
        Box::pin(async move {
            let (plans, skills) =
                tokio::try_join!(self.extract_plan_files(), self.extract_skill_files())?;
            Ok(crate::HistoryFiles { plans, skills })
        })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>>;
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>>;

    /// The transcript file(s) whose `(path, byte length, mtime)` define this
    /// session's history-cache freshness (`mainframe_chat`'s persistent
    /// snapshot cache, built around `load_history`'s cost on a large
    /// transcript). Resolved exactly as `load_history` resolves its own
    /// sources, so a fingerprint built from this list misses the moment
    /// `load_history`'s result would actually change.
    ///
    /// The default, an empty list, means "do not cache": for an adapter that
    /// cannot cheaply list and stat its own transcript files.
    fn history_sources(&self) -> BoxFuture<'_, Vec<PathBuf>> {
        Box::pin(async { Vec::new() })
    }
    /// Dependencies observed during the last load; `None` disables snapshot writes.
    fn history_dependencies(&self) -> Option<Vec<crate::HistoryDependency>> {
        Some(Vec::new())
    }
    fn history_state(&self) -> serde_json::Value {
        serde_json::Value::Null
    }
    fn validate_history_state<'a>(&'a self, state: &'a serde_json::Value) -> BoxFuture<'a, bool> {
        Box::pin(async move { state.is_null() })
    }

    /// Stop a running background task by id. An adapter whose CLI cannot stop
    /// one task keeps the default refusal.
    fn stop_background_task(&self, _task_id: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Err(AdapterError::Unsupported("stop a background task")) })
    }

    /// Apply a fully-resolved tuning to a live session. The default is a no-op.
    fn apply_tuning(&self, _tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
    /// Asks for a new `on_context_usage` report, where the provider gives one on request.
    fn refresh_context_usage(&self) {}

    /// The effort this session runs at, as far as it knows. The sink reads it back, so it must not
    /// take a lock the adapter holds while calling the sink.
    fn effort(&self) -> SessionEffort {
        SessionEffort::default()
    }
}
