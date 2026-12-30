//! A minimal `Adapter`/`AdapterSession` pair that actually "spawns" (unlike
//! `routes/session_transcripts.rs`'s `StubAdapter`, whose `create_session` is
//! `unreachable!`) — for route tests that need `ctx.chat.chat_manager` wired to a
//! real `ChatManager` and drive it through a create/start round trip without
//! touching a real CLI process.
#![cfg(test)]

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use mainframe_adapter_api::{
    Adapter, AdapterError, AdapterSession, BoxFuture, ContextFiles, HistoryPageFuture, ImageInput,
    WindowRequest,
};
use mainframe_types::adapter::{
    AdapterCapabilities, AdapterModel, AdapterProcess, AdapterProcessStatus, ControlResponse,
    InterruptOutcome, SessionOptions, SessionSpawnOptions,
};
use mainframe_types::chat::{ChatMessage, ResolvedTuning};
use mainframe_types::context::SkillFileEntry;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use mainframe_types::transcript::TranscriptLocation;

mod adapter;
mod app_ctx;
mod live;
mod paged;
mod skills;
mod stop;
mod writer;
mod written;
pub(crate) use live::LiveStub;
pub(crate) use paged::StubHistory;
pub(crate) use skills::StubSkills;
pub(crate) use stop::CODEX_STOP_WAIT;
pub(crate) use writer::StubWriter;
pub(crate) use written::written_chat;

pub(crate) use app_ctx::build_test_context;

static NEXT_SESSION_ID: AtomicUsize = AtomicUsize::new(1);

/// Registers under whatever `id` it is built with (route tests use `"claude"`
/// to match their bodies' `adapterId`). `no_persistence` mirrors the
/// registry capability the chat spawn decision reads.
pub(crate) struct StubAdapter {
    id: String,
    no_persistence: bool,
    pub(crate) fork: bool,
    pub(crate) transcript_location: Option<TranscriptLocation>,
    pub(crate) conflicts: Vec<String>,
    pub(crate) tool_reader: Option<Arc<dyn Adapter>>,
    /// How many `StubSession::kill` calls this adapter's sessions have seen
    /// (shared across every session it hands out) — lets a caller prove a
    /// project/chat teardown actually stopped a live process.
    pub(crate) kills: Arc<AtomicUsize>,
    /// Set by [`StubAdapter::live`]: sessions stay spawned, keep their sink so
    /// a test can raise session events, and record permission answers.
    pub(crate) live: Option<Arc<LiveStub>>,
    /// What every session's `load_subagent_history` returns; `None` fails it.
    pub(crate) subagent_rows: Option<Arc<Vec<ChatMessage>>>,
    /// Pages `load_history_page` serves; see `paged.rs`.
    pub(crate) pager: Option<Arc<StubHistory>>,
    /// The `codex_home` each chat's session was created with.
    pub(crate) codex_homes: Arc<std::sync::Mutex<CodexHomes>>,
    pub(crate) skills: Option<Arc<StubSkills>>,
    pub(crate) writer: Arc<StubWriter>,
}

pub(crate) type CodexHomes = std::collections::HashMap<String, Option<std::path::PathBuf>>;

impl StubAdapter {
    pub(crate) fn new(id: &str, no_persistence: bool) -> Arc<Self> {
        Arc::new(Self {
            id: id.to_string(),
            no_persistence,
            fork: false,
            transcript_location: None,
            tool_reader: None,
            conflicts: Vec::new(),
            kills: Arc::new(AtomicUsize::new(0)),
            live: None,
            subagent_rows: None,
            pager: None,
            codex_homes: Arc::default(),
            skills: None,
            writer: Arc::default(),
        })
    }

    pub(crate) fn live(id: &str) -> Arc<Self> {
        Arc::new(Self {
            id: id.to_string(),
            no_persistence: false,
            fork: false,
            transcript_location: None,
            tool_reader: None,
            conflicts: Vec::new(),
            kills: Arc::new(AtomicUsize::new(0)),
            live: Some(Arc::default()),
            subagent_rows: None,
            pager: None,
            codex_homes: Arc::default(),
            skills: None,
            writer: Arc::default(),
        })
    }
}

pub(super) struct StubSession {
    chat_id: String,
    id: String,
    adapter_id: String,
    project_path: String,
    kills: Arc<AtomicUsize>,
    live: Option<Arc<LiveStub>>,
    spawned: AtomicBool,
    subagent_rows: Option<Arc<Vec<ChatMessage>>>,
    pager: Option<Arc<StubHistory>>,
}

fn ok<'a>() -> BoxFuture<'a, Result<(), AdapterError>> {
    Box::pin(async { Ok(()) })
}

impl AdapterSession for StubSession {
    fn id(&self) -> &str {
        &self.id
    }
    fn adapter_id(&self) -> &str {
        &self.adapter_id
    }
    fn project_path(&self) -> &str {
        &self.project_path
    }
    fn effective_permission_mode(&self) -> Option<PermissionMode> {
        *self.live.as_ref()?.effective.lock().unwrap()
    }
    fn auto_turned_down(&self) -> bool {
        let live = self.live.as_ref();
        live.is_some_and(|live| live.auto_turned_down.load(Ordering::SeqCst))
    }
    fn is_spawned(&self) -> bool {
        self.spawned.load(Ordering::SeqCst)
    }
    fn spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn mainframe_adapter_api::SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        Box::pin(async move {
            if let Some(sink) = sink {
                sink.on_init(&self.id);
                if let Some(live) = &self.live {
                    let mode = options.and_then(|options| options.permission_mode);
                    live.modes
                        .lock()
                        .unwrap()
                        .push((self.chat_id.clone(), mode));
                    live.sinks
                        .lock()
                        .unwrap()
                        .insert(self.chat_id.clone(), sink);
                    self.spawned.store(true, Ordering::SeqCst);
                }
            }
            Ok(AdapterProcess {
                id: self.id.clone(),
                adapter_id: self.adapter_id.clone(),
                chat_id: self.id.clone(),
                pid: 0,
                status: AdapterProcessStatus::Running,
                project_path: self.project_path.clone(),
                model: None,
            })
        })
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        self.kills.fetch_add(1, Ordering::SeqCst);
        if let Some(live) = &self.live
            && live.refuse_kill.load(Ordering::SeqCst)
        {
            return Box::pin(async { Err(AdapterError::Timeout("the stub never stops")) });
        }
        ok()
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
        if let Some(live) = &self.live {
            live.record_send(&self.chat_id, message);
        }
        ok()
    }
    fn supports_steer(&self) -> bool {
        self.live.is_some()
    }
    fn ready_for_input(&self) -> bool {
        !self
            .live
            .as_ref()
            .is_some_and(|live| live.not_ready.load(Ordering::SeqCst))
    }
    fn work_quiescence(&self) -> mainframe_adapter_api::adapter::InputQuiescence {
        let busy = self
            .live
            .as_ref()
            .is_some_and(|live| live.work_busy.load(Ordering::SeqCst));
        if busy {
            mainframe_adapter_api::adapter::InputQuiescence::Busy
        } else {
            mainframe_adapter_api::adapter::InputQuiescence::Quiet
        }
    }
    fn supports_replay_ack(&self) -> bool {
        self.live
            .as_ref()
            .is_some_and(|live| live.replay_ack.load(Ordering::SeqCst))
    }
    fn steer(
        &self,
        message: String,
        _images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        if let Some(live) = &self.live {
            live.steered
                .lock()
                .unwrap()
                .push((self.chat_id.clone(), message, uuid));
        }
        ok()
    }
    fn respond_to_permission(
        &self,
        response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        if let Some(live) = &self.live {
            live.answers.lock().unwrap().push(response);
        }
        ok()
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        Box::pin(stop::interrupt(self.live.as_deref()))
    }
    fn interrupt_with_outcome(&self) -> BoxFuture<'_, Result<InterruptOutcome, AdapterError>> {
        Box::pin(stop::interrupt_with_outcome(self))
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
    fn cancel_queued_message(&self, _uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        Box::pin(async { Ok(false) })
    }
    fn get_context_files(&self) -> ContextFiles {
        ContextFiles::default()
    }
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin(async { paged::whole(self.pager.as_deref()) })
    }
    fn load_history_window<'a>(&'a self, req: WindowRequest<'a>) -> HistoryPageFuture<'a> {
        paged::window(self.pager.as_deref(), req)
    }
    fn will_page_history(&self) -> BoxFuture<'_, bool> {
        paged::will_page(self.pager.as_deref())
    }
    fn history_sources(&self) -> BoxFuture<'_, Vec<std::path::PathBuf>> {
        paged::sources(self.pager.as_deref())
    }
    fn load_subagent_history(
        &self,
        _agent_id: String,
    ) -> BoxFuture<'_, Result<Arc<Vec<ChatMessage>>, AdapterError>> {
        let rows = self.subagent_rows.clone();
        Box::pin(async move { rows.ok_or(AdapterError::Unavailable("no sub-agent rows")) })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        Box::pin(async { Ok(Vec::new()) })
    }
    fn apply_tuning(&self, _tuning: ResolvedTuning) -> BoxFuture<'_, Result<(), AdapterError>> {
        ok()
    }
}
