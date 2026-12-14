use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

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
use mainframe_types::skill::SkillInvocation;

/// One message the agent was sent, with the skill it selected.
pub type Sent = (String, Option<SkillInvocation>);

#[path = "skill_shelf.rs"]
pub mod skill_shelf;

#[derive(Default)]
pub struct ToolTimingAdapter {
    sink: Arc<Mutex<Option<Arc<dyn SessionSink>>>>,
    /// While set, interrupting or stopping a session, or one of its tasks,
    /// fails.
    pub fail_stop: Arc<AtomicBool>,
    /// Every answer the session's gates got, in order.
    pub responses: Arc<Mutex<Vec<ControlResponse>>>,
    pub shelf: Arc<skill_shelf::SkillShelf>,
    sent: Arc<Mutex<Vec<Sent>>>,
    /// Reports background work, the way the Claude adapter does.
    pub reports_background: bool,
    /// Every background task the session was asked to stop, in order.
    pub stopped: Arc<Mutex<Vec<String>>>,
    /// Every interrupt, in order: `everything`, or `turn` for one that leaves
    /// background work running.
    pub interrupts: Arc<Mutex<Vec<&'static str>>>,
}

impl ToolTimingAdapter {
    pub fn sink(&self) -> Arc<dyn SessionSink> {
        self.sink.lock().unwrap().clone().expect("session spawned")
    }

    /// What the agent was sent, oldest first.
    pub fn sent(&self) -> Vec<Sent> {
        self.sent.lock().unwrap().clone()
    }
}

impl Adapter for ToolTimingAdapter {
    fn id(&self) -> &str {
        "tool-timing-cli"
    }
    fn name(&self) -> &str {
        "Tool timing CLI"
    }
    fn reports_background_work(&self) -> bool {
        self.reports_background
    }
    fn capabilities(&self) -> AdapterCapabilities {
        AdapterCapabilities {
            plan_mode: false,
            no_persistence: false,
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
        Arc::new(ToolTimingSession {
            id: options.mainframe_chat_id,
            project_path: options.project_path,
            sink: Arc::clone(&self.sink),
            fail_stop: Arc::clone(&self.fail_stop),
            responses: Arc::clone(&self.responses),
            sent: Arc::clone(&self.sent),
            stopped: Arc::clone(&self.stopped),
            interrupts: Arc::clone(&self.interrupts),
        })
    }
    fn kill_all(&self) {}
    fn skills(&self) -> Option<Arc<dyn mainframe_adapter_api::SkillsProvider>> {
        Some(self.shelf.clone())
    }
    fn get_tool_categories(&self) -> Option<mainframe_types::display::ToolCategories> {
        Some(mainframe_types::display::ToolCategories {
            subagent: std::collections::HashSet::from(["Task".into()]),
            explore: Default::default(),
            hidden: Default::default(),
            progress: Default::default(),
        })
    }
}

struct ToolTimingSession {
    id: String,
    project_path: String,
    sink: Arc<Mutex<Option<Arc<dyn SessionSink>>>>,
    fail_stop: Arc<AtomicBool>,
    responses: Arc<Mutex<Vec<ControlResponse>>>,
    sent: Arc<Mutex<Vec<Sent>>>,
    stopped: Arc<Mutex<Vec<String>>>,
    interrupts: Arc<Mutex<Vec<&'static str>>>,
}

impl ToolTimingSession {
    fn interrupted(&self, scope: &'static str) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.interrupts.lock().unwrap().push(scope);
        let outcome = self.stop_outcome();
        Box::pin(async move { outcome })
    }
    fn stop_outcome(&self) -> Result<(), AdapterError> {
        if self.fail_stop.load(Ordering::SeqCst) {
            return Err(AdapterError::Message("the session refused to stop".into()));
        }
        Ok(())
    }
}

impl AdapterSession for ToolTimingSession {
    fn id(&self) -> &str {
        &self.id
    }
    fn adapter_id(&self) -> &str {
        "tool-timing-cli"
    }
    fn project_path(&self) -> &str {
        &self.project_path
    }
    fn is_spawned(&self) -> bool {
        true
    }

    fn spawn(
        &self,
        _options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        Box::pin(async move {
            *self.sink.lock().unwrap() = sink;
            Ok(AdapterProcess {
                id: self.id.clone(),
                adapter_id: "tool-timing-cli".to_string(),
                chat_id: self.id.clone(),
                pid: 0,
                status: AdapterProcessStatus::Running,
                project_path: self.project_path.clone(),
                model: None,
            })
        })
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        let outcome = self.stop_outcome();
        Box::pin(async move { outcome })
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        None
    }

    fn send_message(
        &self,
        message: String,
        _images: Vec<ImageInput>,
        _uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.sent.lock().unwrap().push((message, None));
        Box::pin(async { Ok(()) })
    }
    fn send_skill_message(
        &self,
        message: String,
        _images: Vec<ImageInput>,
        skill: SkillInvocation,
        _uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.sent.lock().unwrap().push((message, Some(skill)));
        Box::pin(async { Ok(()) })
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.responses.lock().unwrap().push(response);
        Box::pin(async { Ok(()) })
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.interrupted("everything")
    }
    fn interrupt_foreground(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.interrupted("turn")
    }
    fn set_model(&self, _model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
    fn set_permission_mode(&self, _mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
    fn set_plan_mode(&self, _on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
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
        task_id: String,
    ) -> BoxFuture<'_, Result<StopBackgroundTaskResult, AdapterError>> {
        self.stopped.lock().unwrap().push(task_id);
        let refused = self.fail_stop.load(Ordering::SeqCst);
        Box::pin(async move {
            Ok(StopBackgroundTaskResult {
                ok: !refused,
                error: refused.then(|| "the session refused to stop pid 4242".to_string()),
            })
        })
    }
    fn apply_tuning(&self, _tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
}
