use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use super::fake_session_helpers::{err, ok};
use crate::{AdapterError, AdapterSession, BoxFuture, ContextFiles, ImageInput, SessionSink};
use mainframe_types::adapter::{
    AdapterProcess, AdapterProcessStatus, ControlResponse, SessionSpawnOptions,
};
use mainframe_types::chat::ChatMessage;
use mainframe_types::context::SkillFileEntry;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
/// A configurable adapter session that records calls from chat managers.
#[derive(Default)]
pub struct FakeSession {
    pub session_id: Option<String>,
    pub adapter: Option<String>,
    pub plan_paths: Vec<String>,
    pub skill_paths: Vec<SkillFileEntry>,
    pub scan_records: Option<Vec<ChatMessage>>,
    pub spawned: bool,
    pub activity: Option<i64>,
    /// Overrides `activity` once set, so a test can bump "last activity" after
    /// construction (AC4's activity-injected-after-selection race).
    pub activity_override: Mutex<Option<i64>>,
    pub kill_count: AtomicUsize,
    pub fail_kill: AtomicBool,
    pub closing: AtomicBool,
    /// When set, each `kill` waits for a permit first.
    pub kill_gate: Option<Arc<tokio::sync::Semaphore>>,
    pub apply_tuning_calls: AtomicUsize,
    /// `apply_tuning_calls` as it stood at each `refresh_context_usage`.
    pub context_usage_refreshes: Mutex<Vec<usize>>,
    pub set_model_calls: Mutex<Vec<String>>,
    pub set_permission_mode_calls: Mutex<Vec<ExecutionMode>>,
    pub set_plan_mode_calls: Mutex<Vec<bool>>,
    /// When `false`, the corresponding setter resolves to `Err` (CLI rejected).
    pub set_model_ok: bool,
    pub model_requires_restart: bool,
    pub effort: mainframe_types::model_choice::SessionEffort,
    pub model_gate: Option<Arc<(tokio::sync::Notify, tokio::sync::Notify)>>,
    pub set_permission_mode_ok: bool,
    pub set_plan_mode_ok: bool,
    pub refused_mode: Option<(ExecutionMode, &'static str)>,
    /// Configurable history returned by `load_history` (empty by default).
    pub history: Vec<ChatMessage>,
    pub history_gate: Option<Arc<(tokio::sync::Notify, tokio::sync::Notify)>>,
    /// Each sub-agent's own messages, by agent id; any other id is refused.
    pub subagents: HashMap<String, Arc<Vec<ChatMessage>>>,
    /// What `load_history_page` serves; empty pages mean "cannot page".
    pub pager: super::fake_pages::FakePages,
    pub history_fails: Option<Arc<AtomicBool>>,
    /// When set, every `load_history` call bumps it — how a test proves a
    /// path loads the transcript once rather than twice.
    pub history_loads: Option<Arc<AtomicUsize>>,
    /// When set, every `load_history_background` call bumps it (and also
    /// counts in `history_loads`).
    pub background_loads: Option<Arc<AtomicUsize>>,
    /// `AdapterSession::history_sources`: empty by default (the trait's "do not
    /// cache"), so only a test that sets real, stat-able paths hits the cache.
    pub history_sources: Vec<PathBuf>,
    /// Collected files reported by `peek_history_files`.
    pub history_files: Mutex<Option<crate::CollectedHistoryFiles>>,
    /// What `load_history` collects into `history_files`, as a real read does.
    pub collects_files: Option<crate::CollectedHistoryFiles>,
    /// Fires synchronously inside `respond_to_permission`, before it resolves —
    /// lets a test land a concurrent mutation (e.g. a cancel) "during" the CLI
    /// round-trip an `.await` on this call represents.
    pub on_respond_to_permission: Option<Arc<dyn Fn() + Send + Sync>>,
    pub spawn_ok: bool,
    pub spawn_errno: Option<i32>,
    pub spawn_failure_gate: Option<Arc<tokio::sync::Semaphore>>,
    pub spawned_after_spawn: AtomicBool,
    pub effective_permission_mode: Mutex<Option<PermissionMode>>,
    pub spawn_options: Mutex<Option<SessionSpawnOptions>>,
}

impl AdapterSession for FakeSession {
    fn apply_tuning(
        &self,
        _tuning: mainframe_types::chat::ResolvedTuning,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.apply_tuning_calls.fetch_add(1, Ordering::SeqCst);
        ok()
    }
    fn refresh_context_usage(&self) {
        let tunings = self.apply_tuning_calls.load(Ordering::SeqCst);
        self.context_usage_refreshes.lock_recover().push(tunings);
    }
    fn id(&self) -> &str {
        self.session_id.as_deref().unwrap_or("sess")
    }
    fn adapter_id(&self) -> &str {
        self.adapter.as_deref().unwrap_or("claude")
    }
    fn project_path(&self) -> &str {
        "/tmp"
    }
    fn is_spawned(&self) -> bool {
        self.spawned || self.spawned_after_spawn.load(Ordering::SeqCst)
    }
    fn is_closing(&self) -> bool {
        self.closing.load(Ordering::SeqCst)
    }
    fn effective_permission_mode(&self) -> Option<PermissionMode> {
        *self.effective_permission_mode.lock_recover()
    }
    fn model_requires_restart(&self, _model: &str) -> bool {
        self.model_requires_restart
    }
    fn effort(&self) -> mainframe_types::model_choice::SessionEffort {
        self.effort.clone()
    }
    fn last_activity_at(&self) -> Option<i64> {
        self.activity_override.lock_recover().or(self.activity)
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        _sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        *self.spawn_options.lock_recover() = options;
        if let Some(errno) = self.spawn_errno {
            return Box::pin(async move { Err(self.spawn_failure(errno).await) });
        }
        if !self.spawn_ok {
            return err("unused");
        }
        self.spawned_after_spawn.store(true, Ordering::SeqCst);
        Box::pin(async {
            Ok(AdapterProcess {
                id: self.id().to_string(),
                adapter_id: self.adapter_id().to_string(),
                chat_id: "c1".to_string(),
                pid: 1,
                status: AdapterProcessStatus::Running,
                project_path: "/tmp".to_string(),
                model: None,
            })
        })
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.kill_count.fetch_add(1, Ordering::SeqCst);
        Box::pin(async move {
            if let Some(gate) = &self.kill_gate {
                gate.acquire().await.map(|permit| permit.forget()).ok();
            }
            if self.fail_kill.load(Ordering::SeqCst) {
                return Err(AdapterError::Message(
                    "fixture did not confirm shutdown".into(),
                ));
            }
            Ok(())
        })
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
        if let Some(hook) = &self.on_respond_to_permission {
            hook();
        }
        ok()
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
    fn set_model(&self, model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        let gated = model == "default";
        self.set_model_calls.lock_recover().push(model);
        if gated && let Some(gate) = &self.model_gate {
            return Box::pin(async move {
                gate.0.notify_one();
                gate.1.notified().await;
                Ok(())
            });
        }
        if self.set_model_ok {
            ok()
        } else {
            err("set_model failed: timeout")
        }
    }
    fn set_permission_mode(&self, mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.set_permission_mode_calls.lock_recover().push(mode);
        if self.set_permission_mode_ok {
            ok()
        } else {
            err("set_permission_mode failed")
        }
    }
    fn permission_mode_refusal(&self, mode: ExecutionMode) -> Option<AdapterError> {
        let (refused, reason) = self.refused_mode?;
        (mode == refused).then_some(AdapterError::Unavailable(reason))
    }
    fn set_plan_mode(&self, on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.set_plan_mode_calls.lock_recover().push(on);
        if self.set_plan_mode_ok {
            ok()
        } else {
            err("set_plan_mode failed")
        }
    }
    fn cancel_queued_message(&self, _uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin(async { Ok(false) })
    }
    fn get_context_files(&self) -> ContextFiles {
        ContextFiles::default()
    }
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        if let Some(loads) = &self.history_loads {
            loads.fetch_add(1, Ordering::SeqCst);
        }
        if let Some(files) = &self.collects_files {
            *self.history_files.lock_recover() = Some(files.clone());
        }
        let history = self.history.clone();
        let gate = self.history_gate.clone();
        let fails = self.history_fails.clone();
        Box::pin(async move {
            if let Some(gate) = gate {
                gate.0.notify_one();
                gate.1.notified().await;
            }
            if fails.is_some_and(|fails| fails.load(Ordering::SeqCst)) {
                return Err(AdapterError::Message("fixture history failure".into()));
            }
            Ok(history)
        })
    }
    fn load_history_background(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        if let Some(loads) = &self.background_loads {
            loads.fetch_add(1, Ordering::SeqCst);
        }
        self.load_history()
    }
    fn load_subagent_history(
        &self,
        agent_id: String,
    ) -> BoxFuture<'_, Result<Arc<Vec<ChatMessage>>, AdapterError>> {
        let rows = self.subagents.get(&agent_id).cloned();
        Box::pin(async move { rows.ok_or(AdapterError::Unavailable("no such sub-agent")) })
    }
    fn load_history_window<'a>(
        &'a self,
        req: crate::WindowRequest<'a>,
    ) -> crate::HistoryPageFuture<'a> {
        self.pager.window(req)
    }
    fn will_page_history(&self) -> BoxFuture<'_, bool> {
        let pages = !self.pager.pages.is_empty();
        Box::pin(async move { pages })
    }
    fn history_sources(&self) -> BoxFuture<'_, Vec<PathBuf>> {
        let sources = self.history_sources.clone();
        Box::pin(async move { sources })
    }
    fn peek_history_files(&self) -> Option<crate::CollectedHistoryFiles> {
        self.history_files.lock_recover().clone()
    }
    fn take_history_files(&self) -> Option<crate::CollectedHistoryFiles> {
        self.history_files.lock_recover().take()
    }
    fn restore_history_files(&self, files: crate::CollectedHistoryFiles) {
        *self.history_files.lock_recover() = Some(files);
    }
    fn load_scan_records<'a>(
        &'a self,
        canonical: Option<&'a [ChatMessage]>,
    ) -> BoxFuture<'a, Result<std::borrow::Cow<'a, [ChatMessage]>, AdapterError>> {
        Box::pin(async move {
            match (&self.scan_records, canonical) {
                (Some(records), _) => Ok(std::borrow::Cow::Borrowed(records.as_slice())),
                (None, Some(history)) => Ok(std::borrow::Cow::Borrowed(history)),
                (None, None) => self.load_history().await.map(std::borrow::Cow::Owned),
            }
        })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        let paths = self.plan_paths.clone();
        Box::pin(async move { Ok(paths) })
    }
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        let paths = self.skill_paths.clone();
        Box::pin(async move { Ok(paths) })
    }
}
