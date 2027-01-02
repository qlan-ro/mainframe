use super::*;
use mainframe_adapter_api::{ContextFiles, SessionSink};
use mainframe_types::sync::LockExt as _;
use mainframe_types::{
    adapter::{AdapterProcess, ContextUsage, SessionSpawnOptions},
    compaction::*,
    settings::ExecutionMode,
};
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_types::adapter::InterruptOutcome;

type WriteGuard = mainframe_adapter_api::adapter::QueuedWriteCheck;

pub(super) struct IdleTestSession {
    pub inner: crate::test_support::FakeSession,
    pub supported: bool,
    pub class: CacheClassification,
    pub ready: AtomicBool,
    pub requests: Mutex<Vec<NativeCompactionRequest>>,
    pub sent: Mutex<Vec<(String, Option<String>)>>,
    pub steered: Mutex<Vec<String>>,
    /// Every turn that also ran a skill: its text and the skill.
    pub skills: Mutex<Vec<(String, mainframe_types::skill::SkillInvocation)>>,
    pub task_results_steered: Mutex<Vec<String>>,
    pub sink: Mutex<Option<Arc<dyn SessionSink>>>,
    pub started: tokio::sync::Notify,
    pub finish: tokio::sync::Notify,
    pub fail: bool,
    pub hold_compact_boundary: bool,
    pub can_steer: bool,
    pub stop_outcome: InterruptOutcome,
    pub legacy: bool,
    pub send_failure: Mutex<Option<AdapterError>>,
    pub steer_failure: Mutex<Option<AdapterError>>,
    pub acknowledge_by_echo: bool,
    pub reads_slash: bool,
    pub replay_ack: bool,
    pub capture_guard: bool,
    pub write_guard: Mutex<Option<WriteGuard>>,
    pub history: Mutex<Option<Result<Vec<ChatMessage>, AdapterError>>>,
    pub send_timeout: Option<std::time::Duration>,
    pub hold_send: AtomicBool,
    pub send_started: tokio::sync::Notify,
    pub quiescence: Mutex<mainframe_adapter_api::adapter::InputQuiescence>,
    pub beside_turn: AtomicBool,
    pub turn_quiescence: Mutex<mainframe_adapter_api::adapter::InputQuiescence>,
    /// Runs inside the next interrupt, before it answers.
    pub during_interrupt: Mutex<Option<BoxFuture<'static, ()>>>,
    /// Runs inside the next steer, before it answers.
    pub during_steer: Mutex<Option<BoxFuture<'static, ()>>>,
    pub interrupt_failure: Mutex<Option<AdapterError>>,
    /// What the next context refresh reports.
    pub context_report: Mutex<Option<ContextUsage>>,
    pub lock_probe: lock_probe::LockProbe,
}
#[path = "idle_test_session_init.rs"]
mod init;
#[path = "idle_test_lock_probe.rs"]
mod lock_probe;
#[path = "idle_test_write.rs"]
mod write;
pub(super) use write::{attempt_write, write_through};

impl AdapterSession for IdleTestSession {
    fn stop_background_task(&self, id: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.stop_background_task(id)
    }
    fn refresh_context_usage(&self) {
        let report = self.context_report.lock_recover().take();
        if let (Some(report), Some(sink)) = (report, self.sink.lock_recover().as_ref()) {
            sink.on_context_usage(report);
        }
    }
    fn supports_native_compaction(&self) -> bool {
        self.supported
    }
    fn cache_classification(&self) -> CacheClassification {
        self.class
    }
    fn ready_for_input(&self) -> bool {
        self.lock_probe.asked("ready_for_input");
        self.ready.load(Ordering::SeqCst)
    }
    fn turn_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        self.lock_probe.asked("turn_quiescence");
        *self.turn_quiescence.lock_recover()
    }

    fn input_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        self.lock_probe.asked("input_quiescence");
        *self.quiescence.lock_recover()
    }
    fn works_beside_turn(&self) -> bool {
        self.lock_probe.asked("works_beside_turn");
        self.beside_turn.load(Ordering::SeqCst)
    }
    fn native_compact(
        &self,
        request: NativeCompactionRequest,
    ) -> BoxFuture<'_, Result<CompactionMetadata, AdapterError>> {
        Box::pin(async move {
            self.requests.lock_recover().push(request.clone());

            let mut metadata = request.metadata((!self.legacy).then_some("boundary"));
            if self.adapter_id() == "codex" {
                metadata.command_uuid = None;
            }
            metadata.before_tokens = Some(20_000);
            metadata.after_tokens = Some(2_000);
            if self.hold_compact_boundary {
                self.started.notify_one();
                self.finish.notified().await;
            }
            if !self.fail
                && let Some(sink) = self.sink.lock_recover().as_ref()
            {
                sink.on_compact_with_metadata(metadata.clone());
            }
            if !self.hold_compact_boundary {
                self.started.notify_one();
                self.finish.notified().await;
            }
            if self.fail {
                return Err(AdapterError::Message("test failure".into()));
            }
            Ok(metadata)
        })
    }
    fn id(&self) -> &str {
        self.inner.id()
    }
    fn adapter_id(&self) -> &str {
        self.inner.adapter_id()
    }
    fn project_path(&self) -> &str {
        self.inner.project_path()
    }
    fn is_spawned(&self) -> bool {
        self.lock_probe.asked("is_spawned");
        self.inner.is_spawned()
    }
    fn last_activity_at(&self) -> Option<i64> {
        self.inner.last_activity_at()
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        self.inner.spawn(options, sink)
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.kill()
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        self.lock_probe.asked("get_process_info");
        self.inner.get_process_info()
    }
    fn send_message(
        &self,
        message: String,
        _images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.sent.lock_recover().push((message, uuid));
        let failure = self.send_failure.lock_recover().take();
        Box::pin(async move {
            self.send_started.notify_one();
            if self.hold_send.load(Ordering::SeqCst) {
                std::future::pending::<()>().await;
            }
            if let Some(timeout) = self.send_timeout {
                return tokio::time::timeout(timeout, std::future::pending())
                    .await
                    .map_err(|_| AdapterError::Message("turn/start timed out".into()));
            }
            failure.map_or(Ok(()), Err)
        })
    }
    fn send_skill_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        skill: mainframe_types::skill::SkillInvocation,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.skills.lock_recover().push((message.clone(), skill));
        self.send_message(message, images, uuid)
    }
    fn guard_queued_write(&self, _uuid: String, guard: WriteGuard) -> bool {
        if self.capture_guard {
            *self.write_guard.lock_recover() = Some(guard);
        }
        self.capture_guard
    }
    fn reads_slash_commands(&self) -> bool {
        self.reads_slash
    }
    fn acknowledges_queued_input_by_echo(&self) -> bool {
        self.acknowledge_by_echo
    }
    fn supports_replay_ack(&self) -> bool {
        self.replay_ack
    }
    fn supports_steer(&self) -> bool {
        self.can_steer || self.adapter_id() == "codex"
    }
    fn steer(
        &self,
        message: String,
        _: Vec<ImageInput>,
        _: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.steered.lock_recover().push(message);
        let during = self.during_steer.lock_recover().take();
        let failure = self.steer_failure.lock_recover().take();
        Box::pin(write::steered(during, failure))
    }
    fn steer_task_result(
        &self,
        message: String,
        _: Vec<ImageInput>,
        _: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.task_results_steered.lock_recover().push(message);
        Box::pin(async { Ok(()) })
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.respond_to_permission(response)
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        let during = self.during_interrupt.lock_recover().take();
        let failure = self.interrupt_failure.lock_recover().take();
        Box::pin(async move {
            if let Some(during) = during {
                during.await;
            }
            failure.map_or(Ok(()), Err)
        })
    }
    fn interrupt_with_outcome(&self) -> BoxFuture<'_, Result<InterruptOutcome, AdapterError>> {
        Box::pin(async {
            match self.stop_outcome {
                InterruptOutcome::Stopped => self.interrupt().await?,
                InterruptOutcome::ForceStopped => {
                    if let Some(sink) = self.sink.lock_recover().as_ref() {
                        sink.on_force_stopping();
                        sink.on_exit(None);
                    }
                }
                InterruptOutcome::NothingToStop => {}
            }
            Ok(self.stop_outcome)
        })
    }
    fn set_model(&self, model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.set_model(model)
    }
    fn set_permission_mode(&self, mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.set_permission_mode(mode)
    }
    fn set_plan_mode(&self, on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.set_plan_mode(on)
    }
    fn cancel_queued_message(&self, uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        self.inner.cancel_queued_message(uuid)
    }
    fn get_context_files(&self) -> ContextFiles {
        self.inner.get_context_files()
    }
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        let history = self.history.lock_recover().take();
        Box::pin(async {
            match history {
                Some(history) => history,
                None => self.inner.load_history().await,
            }
        })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        self.inner.extract_plan_files()
    }
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        self.inner.extract_skill_files()
    }
}

pub(super) fn reanchor(deps: &crate::test_support::FakeDeps, completed: Option<i64>) {
    deps.idle_run_begin("c", "fixture-reset").unwrap();
    deps.idle_run_begin("c", "run").unwrap();
    deps.idle_run_complete("c", "run", completed).unwrap();
}
