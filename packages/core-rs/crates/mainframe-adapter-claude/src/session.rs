use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU8, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;

use nanoid::nanoid;
use serde_json::{Value, json};
use tokio::sync::Notify;

use mainframe_adapter_api::{
    AdapterError, AdapterSession, BoxFuture, ContextFiles, ImageInput, SessionSink,
    StopBackgroundTaskResult,
};
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_runtime::ResolvedPath;
use mainframe_types::adapter::{
    AdapterProcess, AdapterProcessStatus, ControlBehavior, ControlResponse, MessageUsage,
    SessionOptions, SessionSpawnOptions,
};
use mainframe_types::chat::{ChatMessage, ResolvedTuning};
use mainframe_types::context::SkillFileEntry;
use mainframe_types::settings::{ExecutionMode, PermissionMode};

use crate::cliproxy::{self, CliProxyEnv};
use crate::constants::MAINFRAME_SYSTEM_PROMPT_APPEND;
use crate::context_files::collect_claude_context_files;
use crate::events::{handle_stderr, handle_stdout};
use crate::session_control::{ControlRequestChannel, SendAwaitingOpts, StdinTx};
use crate::task_events::ClaudeTaskEvents;
use crate::tuning::tuning_to_flag_settings;

pub(crate) type QueuedWriteGuards =
    Arc<Mutex<HashMap<String, mainframe_adapter_api::adapter::QueuedWriteCheck>>>;

pub struct ClaudeSession {
    pub(crate) maintenance_ids: Mutex<std::collections::HashSet<String>>,
    pub(crate) maintenance: mainframe_adapter_api::compaction_state::CompactionState,
    pub(crate) compaction_start: Mutex<crate::compaction_start::CompactionStart>,
    pub(crate) cache_evidence: Mutex<crate::cache_classification::CacheEvidence>,
    pub(crate) quiescence: Arc<Mutex<crate::quiescence::Quiescence>>,
    span: tracing::Span,
    pub id: String,
    pub project_path: String,
    resume_session_id: Option<String>,
    session_file_path: Option<String>,
    fork_source: Option<mainframe_types::adapter::ForkSource>,
    on_exit: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
    pub control: Arc<ControlRequestChannel>,
    pub(crate) base_permission_mode: Mutex<String>,
    pub(crate) permission_report: Mutex<PermissionReport>,
    executable: Mutex<String>,
    /// The model Mainframe chose; `None` leaves it to the CLI.
    chosen_model: Mutex<Option<String>>,
    /// Set from the CLI's answers; `None` before the first one.
    applied_effort: Arc<Mutex<Option<Option<mainframe_types::adapter::EffortLevel>>>>,
    shared: Arc<SharedSurface>,
    pub(crate) state: Arc<Mutex<ClaudeSessionState>>,
    stdin_tx: Mutex<Option<StdinTx>>,
    queued_write_guards: QueuedWriteGuards,
    weak_self: OnceLock<Weak<ClaudeSession>>,
    resolved_path: ResolvedPath,
    history_files: Mutex<Option<mainframe_adapter_api::CollectedHistoryFiles>>,
    pub(crate) caches: SessionCaches,
}

#[derive(Default)]
pub(crate) struct SessionCaches {
    pub(crate) prompt_snapshot: crate::prompt_snapshot::PromptSnapshot,
    history_index: Option<Arc<crate::history_source_index::HistorySourceIndex>>,
}

impl ClaudeSession {
    pub(crate) fn with_caches(
        mut self,
        index: Option<Arc<crate::history_source_index::HistorySourceIndex>>,
        originals: Arc<crate::prompt_snapshot::OriginalPrompts>,
    ) -> Self {
        self.caches.prompt_snapshot.originals = originals;
        self.caches.history_index = index;
        self
    }

    pub fn new(
        options: SessionOptions,
        on_exit: Option<Box<dyn Fn() + Send + Sync>>,
        background_tasks: Arc<BackgroundTaskTracker>,
        workflow_store: Arc<ClaudeWorkflowStore>,
        resolved_path: ResolvedPath,
    ) -> Self {
        let id = nanoid!();
        let control = Arc::new(ControlRequestChannel::new(id.clone()));
        let chat_id = options.chat_id.clone().unwrap_or_default();
        ClaudeSession {
            maintenance_ids: Default::default(),
            maintenance: Default::default(),
            compaction_start: Default::default(),
            cache_evidence: Default::default(),
            quiescence: Default::default(),
            span: tracing::info_span!("adapter_session", adapter = "claude", session_id = %id, chat_id = ?options.mainframe_chat_id),
            id,
            project_path: options.project_path.clone(),
            resume_session_id: options.chat_id,
            session_file_path: options.session_file_path,
            fork_source: options.fork_source,
            on_exit: Mutex::new(on_exit),
            control,
            base_permission_mode: Mutex::new("default".to_string()),
            permission_report: Mutex::new(PermissionReport::default()),
            executable: Mutex::new("claude".to_string()),
            chosen_model: Mutex::default(),
            applied_effort: Default::default(),
            shared: Arc::new(SharedSurface::starting()),
            state: Arc::new(Mutex::new(ClaudeSessionState {
                chat_id,
                mainframe_chat_id: options.mainframe_chat_id,
                real_project_path: options.project_path,
                buffer: Vec::new(),
                last_assistant_usage: None,
                rejection_stop: Default::default(),
                child: None,
                active_stop_hooks: Default::default(),
                active_tasks: HashMap::new(),
                interrupt_timer: None,
                skill_path_cache: HashMap::new(),
                task_v2_events: Vec::new(),
                task_v2_list_shown: false,
                task_events: ClaudeTaskEvents::new(background_tasks, workflow_store),
                partial: crate::partial_stream::PartialMessageState::default(),
                seen_api_message_ids: std::collections::HashSet::new(),
                presentation: Default::default(),
                agent_facts: Default::default(),
            })),
            stdin_tx: Mutex::new(None),
            queued_write_guards: Default::default(),
            weak_self: OnceLock::new(),
            resolved_path,
            history_files: Mutex::default(),
            caches: Default::default(),
        }
    }
    pub fn init_weak(self: &Arc<Self>) {
        /* expected */
        let _ = self.weak_self.set(Arc::downgrade(self)); // First attachment wins.
    }
    pub fn set_on_exit(&self, cb: Box<dyn Fn() + Send + Sync>) {
        *self.on_exit.lock_recover() = Some(cb);
    }

    fn state(&self) -> std::sync::MutexGuard<'_, ClaudeSessionState> {
        self.state.lock_recover()
    }

    fn stdin_clone(&self) -> Option<StdinTx> {
        self.stdin_tx.lock_recover().clone()
    }
    fn available_stdin(&self) -> Option<StdinTx> {
        match self.stdin_clone() {
            Some(tx) if !tx.is_closed() => Some(tx),
            _ => None,
        }
    }

    pub(crate) fn bump_last_activity(&self) {
        self.shared
            .last_activity_ms
            .store(now_ms(), Ordering::SeqCst);
    }

    pub(crate) fn set_status(&self, s: AdapterProcessStatus) {
        self.shared.status.store(status_to_u8(s), Ordering::SeqCst);
    }

    pub fn is_spawned(&self) -> bool {
        self.state().child.is_some()
    }
    pub(crate) fn is_endpoint_session(&self) -> bool {
        self.shared.endpoint.load(Ordering::SeqCst)
    }

    pub fn last_activity_at(&self) -> i64 {
        self.shared.last_activity_ms.load(Ordering::SeqCst)
    }

    pub fn get_process_info(&self) -> Option<AdapterProcess> {
        let st = self.state();
        st.child.as_ref()?;
        Some(AdapterProcess {
            id: self.id.clone(),
            adapter_id: "claude".to_string(),
            chat_id: st.chat_id.clone(),
            pid: self.shared.pid.load(Ordering::SeqCst) as i64,
            status: u8_to_status(self.shared.status.load(Ordering::SeqCst)),
            project_path: self.project_path.clone(),
            model: None,
        })
    }
    #[cfg(test)]
    pub(crate) fn set_child_for_test(&self, child: ChildHandle) {
        self.state().child = Some(child);
    }
    #[cfg(test)]
    pub(crate) fn set_endpoint_for_test(&self) {
        self.shared.endpoint.store(true, Ordering::SeqCst);
    }
    #[cfg(test)]
    pub(crate) fn set_stdin_for_test(&self, tx: Option<StdinTx>) {
        *self.stdin_tx.lock().unwrap() = tx;
    }
    #[cfg(test)]
    pub(crate) fn chat_id(&self) -> String {
        self.state().chat_id.clone()
    }
    #[cfg(test)]
    pub(crate) fn mainframe_chat_id(&self) -> String {
        self.state().mainframe_chat_id.clone()
    }
}

#[cfg(test)]
mod model_tests;

#[cfg(test)]
#[path = "session_tests_support.rs"]
mod tests;

#[path = "session_adapter.rs"]
mod adapter;
#[path = "session_compaction.rs"]
mod compaction;
#[path = "session_controls.rs"]
mod controls;
#[path = "session_interrupt.rs"]
mod interrupt;
#[path = "session_lifecycle.rs"]
mod lifecycle;
#[cfg(test)]
mod permission_response_tests;
#[path = "session_process.rs"]
mod process;
#[path = "session_prompt.rs"]
mod prompt;
#[path = "session_spawn.rs"]
mod spawn;
#[path = "session_state.rs"]
mod state;
use controls::{execution_mode_cli, has_cancelled_flag, is_terminal_ctrl};
pub use process::{ChildHandle, NullSink, Signal};
#[cfg(test)]
use spawn::build_spawn_command;
pub use state::{ActiveTask, ClaudeSessionState};
use state::{SharedSurface, now_ms, status_to_u8, u8_to_status};
pub(crate) use state::{child_call, emit_child};

#[derive(Default)]
pub(crate) struct PermissionReport {
    pub(crate) effective: Option<PermissionMode>,
    pub(crate) spawn_auto_pending: bool,
    sink: Option<Weak<dyn SessionSink>>,
}
