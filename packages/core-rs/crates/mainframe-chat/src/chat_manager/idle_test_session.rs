use super::*;
use mainframe_adapter_api::{ContextFiles, SessionSink};
use mainframe_types::sync::LockExt as _;
use mainframe_types::{
    adapter::{AdapterProcess, SessionSpawnOptions},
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
    pub sink: Mutex<Option<Arc<dyn SessionSink>>>,
    pub started: tokio::sync::Notify,
    pub finish: tokio::sync::Notify,
    pub fail: bool,
    pub force_stop: bool,
    pub legacy: bool,
    pub send_failure: Mutex<Option<AdapterError>>,
    pub acknowledge_by_echo: bool,
    pub capture_guard: bool,
    pub write_guard: Mutex<Option<WriteGuard>>,
    pub history: Mutex<Option<Result<Vec<ChatMessage>, AdapterError>>>,
    pub send_timeout: Option<std::time::Duration>,
    pub hold_send: AtomicBool,
    pub send_started: tokio::sync::Notify,
    pub quiescence: Mutex<mainframe_adapter_api::adapter::InputQuiescence>,
}
/// Runs a captured guard the way an adapter's writer does when the line comes
/// up with `quiescence` and the pipe always has room; whether the line was
/// written.
pub(super) fn write_through(
    guard: &mut WriteGuard,
    quiescence: mainframe_adapter_api::adapter::InputQuiescence,
) -> bool {
    attempt_write(
        guard,
        quiescence,
        mainframe_adapter_api::adapter::FirstWrite::Accepted,
    )
}

/// Runs a captured guard whose first write attempt ends in `outcome`; whether
/// the guard attempted the write. Like an adapter, it holds the provider
/// lock over `admit` only, and any storage call under it panics.
pub(super) fn attempt_write(
    guard: &mut WriteGuard,
    quiescence: mainframe_adapter_api::adapter::InputQuiescence,
    outcome: mainframe_adapter_api::adapter::FirstWrite,
) -> bool {
    let mut attempted = false;
    {
        let _provider_lock = crate::test_support::forbid_storage();
        guard.admit(quiescence, &mut || {
            attempted = true;
            outcome
        });
    }
    guard.released();
    if attempted && outcome == mainframe_adapter_api::adapter::FirstWrite::Accepted {
        guard.committed();
    }
    attempted
}

impl IdleTestSession {
    pub fn new() -> Self {
        Self {
            inner: crate::test_support::FakeSession {
                spawned: true,
                activity: Some(100),
                ..Default::default()
            },
            supported: true,
            class: CacheClassification::Claude1h,
            ready: AtomicBool::new(true),
            requests: Mutex::new(Vec::new()),
            sent: Mutex::new(Vec::new()),
            steered: Mutex::new(Vec::new()),
            sink: Mutex::new(None),
            started: tokio::sync::Notify::new(),
            finish: tokio::sync::Notify::new(),
            fail: false,
            force_stop: false,
            legacy: false,
            send_failure: Mutex::new(None),
            acknowledge_by_echo: false,
            capture_guard: false,
            write_guard: Default::default(),
            history: Default::default(),
            send_timeout: None,
            hold_send: AtomicBool::new(false),
            send_started: tokio::sync::Notify::new(),
            quiescence: Mutex::new(mainframe_adapter_api::adapter::InputQuiescence::Quiet),
        }
    }
}
impl AdapterSession for IdleTestSession {
    fn stop_background_task(
        &self,
        id: String,
    ) -> BoxFuture<'_, Result<mainframe_adapter_api::StopBackgroundTaskResult, AdapterError>> {
        self.inner.stop_background_task(id)
    }
    fn supports_native_compaction(&self) -> bool {
        self.supported
    }
    fn cache_classification(&self) -> CacheClassification {
        self.class
    }
    fn ready_for_input(&self) -> bool {
        self.ready.load(Ordering::SeqCst)
    }
    fn turn_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        mainframe_adapter_api::adapter::InputQuiescence::Quiet
    }

    fn input_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        *self.quiescence.lock_recover()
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
            if !self.fail
                && let Some(sink) = self.sink.lock_recover().as_ref()
            {
                sink.on_compact_with_metadata(metadata.clone());
            }
            self.started.notify_one();
            self.finish.notified().await;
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
    fn guard_queued_write(&self, _uuid: String, guard: WriteGuard) -> bool {
        if self.capture_guard {
            *self.write_guard.lock_recover() = Some(guard);
        }
        self.capture_guard
    }
    fn acknowledges_queued_input_by_echo(&self) -> bool {
        self.acknowledge_by_echo
    }
    fn supports_steer(&self) -> bool {
        self.adapter_id() == "codex"
    }
    fn steer(
        &self,
        message: String,
        _: Vec<ImageInput>,
        _: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.steered.lock_recover().push(message);
        Box::pin(async { Ok(()) })
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.respond_to_permission(response)
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.inner.interrupt()
    }
    fn interrupt_with_outcome(&self) -> BoxFuture<'_, Result<InterruptOutcome, AdapterError>> {
        Box::pin(async {
            if !self.force_stop {
                return self.interrupt().await.map(|()| InterruptOutcome::Stopped);
            }
            if let Some(sink) = self.sink.lock_recover().as_ref() {
                sink.on_force_stopping();
                sink.on_exit(None);
            }
            Ok(InterruptOutcome::ForceStopped)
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
    fn send_command(
        &self,
        command: String,
        args: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.send_message(
            format!("/{command} {}", args.unwrap_or_default()),
            Vec::new(),
            None,
        )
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
