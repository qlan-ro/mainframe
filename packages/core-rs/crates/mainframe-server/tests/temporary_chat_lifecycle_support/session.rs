//! A fresh process can resume a previous vendor session.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};

/// Process-wide (not per-adapter) so a fresh `TestAdapter` built to model a
/// restart still mints an id distinct from the one before it.
static NEXT_SESSION_ID: AtomicUsize = AtomicUsize::new(1);

use mainframe_adapter_api::{
    Adapter, AdapterError, AdapterSession, BoxFuture, ContextFiles, ImageInput, SessionSink,
    StopBackgroundTaskResult,
};
use mainframe_types::adapter::{
    AdapterCapabilities, AdapterModel, AdapterProcess, AdapterProcessStatus, ControlResponse,
    SessionOptions, SessionSpawnOptions,
};
use mainframe_types::chat::{ChatMessage, ResolvedTuning};
use mainframe_types::context::SkillFileEntry;
use mainframe_types::settings::ExecutionMode;

pub const ADAPTER_ID: &str = "temp-chat-test-cli";

/// `no_persistence` mirrors the registry capability under test; every session
/// it hands out records its id into `spawn_ids` and its cwd into
/// `project_paths` so a test can read what a whole scenario spawned (e.g.
/// before/after a restart).
pub struct TestAdapter {
    adapter_id: &'static str,
    sink: Option<mpsc::Sender<Arc<dyn SessionSink>>>,
    no_persistence: bool,
    pub spawn_ids: Arc<Mutex<Vec<String>>>,
    pub project_paths: Arc<Mutex<Vec<String>>>,
    /// Every `SessionSpawnOptions.no_persistence` a `TestSession::spawn` call
    /// actually received, in order (proves the spawn seam carries the flag
    /// exactly when the capability is on).
    pub spawn_no_persistence: Arc<Mutex<Vec<Option<bool>>>>,
    /// Every session's spawned flag, so a test can end its CLI.
    spawned: Arc<Mutex<Vec<Arc<AtomicBool>>>>,
}

impl TestAdapter {
    /// Every session's CLI exits unexpectedly, leaving its chat untouched.
    pub fn exit_sessions(&self) {
        for spawned in self.spawned.lock().unwrap().iter() {
            spawned.store(false, Ordering::SeqCst);
        }
    }

    pub fn new(no_persistence: bool) -> Arc<Self> {
        Self::build(ADAPTER_ID, no_persistence, None)
    }

    pub fn capturing(
        adapter_id: &'static str,
    ) -> (Arc<Self>, mpsc::Receiver<Arc<dyn SessionSink>>) {
        let (sender, receiver) = mpsc::channel();
        (Self::build(adapter_id, false, Some(sender)), receiver)
    }

    fn build(
        adapter_id: &'static str,
        no_persistence: bool,
        sink: Option<mpsc::Sender<Arc<dyn SessionSink>>>,
    ) -> Arc<Self> {
        Arc::new(Self {
            adapter_id,
            sink,
            no_persistence,
            spawn_ids: Arc::new(Mutex::new(Vec::new())),
            project_paths: Arc::new(Mutex::new(Vec::new())),
            spawn_no_persistence: Arc::new(Mutex::new(Vec::new())),
            spawned: Arc::default(),
        })
    }
}

impl Adapter for TestAdapter {
    fn id(&self) -> &str {
        self.adapter_id
    }
    fn name(&self) -> &str {
        "Temp Chat Test CLI"
    }
    fn capabilities(&self) -> AdapterCapabilities {
        AdapterCapabilities {
            plan_mode: false,
            no_persistence: self.no_persistence,
            fork: false,
            ..AdapterCapabilities::default()
        }
    }
    fn is_installed(&self) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin(async { Ok(true) })
    }
    fn get_version(&self) -> BoxFuture<'_, Result<Option<String>, AdapterError>> {
        Box::pin(async { Ok(None) })
    }
    fn catalog(&self) -> Vec<AdapterModel> {
        Vec::new()
    }
    fn create_session(&self, options: SessionOptions) -> Arc<dyn AdapterSession> {
        let n = NEXT_SESSION_ID.fetch_add(1, Ordering::SeqCst);
        let id = options.chat_id.unwrap_or_else(|| format!("sess-{n}"));
        self.spawn_ids.lock().unwrap().push(id.clone());
        self.project_paths
            .lock()
            .unwrap()
            .push(options.project_path.clone());
        let spawned = Arc::new(AtomicBool::new(false));
        self.spawned.lock().unwrap().push(Arc::clone(&spawned));
        Arc::new(TestSession {
            adapter_id: self.adapter_id,
            sink: self.sink.clone(),
            process_id: format!("process-{n}"),
            vendor_id: id,
            project_path: options.project_path,
            spawned,
            spawn_no_persistence: self.spawn_no_persistence.clone(),
        })
    }
    fn kill_all(&self) {}
}

struct TestSession {
    adapter_id: &'static str,
    sink: Option<mpsc::Sender<Arc<dyn SessionSink>>>,
    vendor_id: String,
    process_id: String,
    project_path: String,
    /// Tracks the real spawn/kill lifecycle. A fresh instance always starts
    /// unspawned (every restart scenario here re-derives its manager rather
    /// than reusing a live session), but a `send_message`-driven respawn within
    /// the SAME manager (the "next send after a CLI exit" path) needs a session
    /// that actually reports spawned once `spawn()` has run.
    spawned: Arc<AtomicBool>,
    /// Shared with the owning `TestAdapter` — `spawn` records into it.
    spawn_no_persistence: Arc<Mutex<Vec<Option<bool>>>>,
}

fn ok<'a>() -> BoxFuture<'a, Result<(), AdapterError>> {
    Box::pin(async { Ok(()) })
}

impl AdapterSession for TestSession {
    fn id(&self) -> &str {
        &self.process_id
    }
    fn adapter_id(&self) -> &str {
        self.adapter_id
    }
    fn project_path(&self) -> &str {
        &self.project_path
    }
    fn is_spawned(&self) -> bool {
        self.spawned.load(Ordering::SeqCst)
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        self.spawn_no_persistence
            .lock()
            .unwrap()
            .push(options.and_then(|o| o.no_persistence));
        Box::pin(async move {
            self.spawned.store(true, Ordering::SeqCst);
            if let Some(sink) = sink {
                sink.on_init(&self.vendor_id);
                if let Some(sender) = &self.sink {
                    sender.send(sink).unwrap();
                }
            }
            Ok(AdapterProcess {
                id: self.process_id.clone(),
                adapter_id: self.adapter_id.to_string(),
                chat_id: self.vendor_id.clone(),
                pid: 0,
                status: AdapterProcessStatus::Running,
                project_path: self.project_path.clone(),
                model: None,
            })
        })
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.spawned.store(false, Ordering::SeqCst);
        ok()
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        None
    }
    fn send_message(
        &self,
        _message: String,
        _images: Vec<ImageInput>,
        _uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn respond_to_permission(
        &self,
        _response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn set_model(&self, _model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn set_permission_mode(&self, _mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn set_plan_mode(&self, _on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn send_command(
        &self,
        _command: String,
        _args: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn cancel_queued_message(&self, _uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin(async { Ok(false) })
    }
    fn get_context_files(&self) -> ContextFiles {
        ContextFiles {
            global: Vec::new(),
            project: Vec::new(),
        }
    }
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }
    fn stop_background_task(
        &self,
        _task_id: String,
    ) -> BoxFuture<'_, Result<StopBackgroundTaskResult, AdapterError>> {
        Box::pin(async {
            Ok(StopBackgroundTaskResult {
                ok: false,
                error: Some("unsupported".to_string()),
            })
        })
    }
    fn apply_tuning(&self, _tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
}
