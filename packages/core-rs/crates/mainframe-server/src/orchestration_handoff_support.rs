//! The harness for `orchestration_handoff_tests.rs`: a parent mid-turn that
//! delegated one task through a real MCP `delegate_task` call, over the
//! orchestration service and its event loop, `DaemonOrchestrationPort`, the
//! real `ChatManager` and a live stub session.

use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_adapter_api::resolve_executable::{
    ExecutableSource, ResolvedExecutable, not_on_path,
};
use mainframe_adapter_codex::CodexAdapter;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::events::DaemonEvent;

use mainframe_orchestration::ports::TaskStore;
use mainframe_orchestration::protocol::RpcReply;
use mainframe_types::adapter::SessionResult;
use mainframe_types::chat::NewChat;
use mainframe_types::orchestration::DelegatedTask;
use serde_json::{Value, json};

use super::DbTaskStore;
use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;

const WAIT: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_millis(5);

/// Waits until `done`; fails the test when it never holds.
pub(super) async fn until(mut done: impl FnMut() -> bool) {
    poll_until(WAIT, POLL, async || done()).await.unwrap();
}

/// Reports every adapter installed, so the launch tools may pick it, with
/// Codex at the given path.
struct Installed(Option<String>);
impl mainframe_adapter_api::Runner for Installed {
    fn run(
        &self,
        _: String,
        _: Vec<String>,
        _: std::time::Duration,
    ) -> mainframe_adapter_api::BoxFuture<'_, mainframe_adapter_api::RunResult> {
        Box::pin(async {
            mainframe_adapter_api::RunResult {
                ok: true,
                stdout: "1.0.0".into(),
            }
        })
    }
}
impl mainframe_adapter_api::RefreshDeps for Installed {
    fn resolve_executable(
        &self,
        adapter_id: String,
    ) -> mainframe_adapter_api::BoxFuture<'_, ResolvedExecutable> {
        let configured = self.0.clone().filter(|_| adapter_id == "codex");
        Box::pin(async move {
            match configured {
                Some(path) => ResolvedExecutable {
                    path,
                    source: ExecutableSource::Config,
                    valid: true,
                    version: None,
                },
                None => not_on_path(&adapter_id),
            }
        })
    }
    fn emit_event(&self, _: mainframe_types::events::DaemonEvent) {}
}

pub(super) struct Handoff {
    pub(super) ctx: Arc<AppCtx>,
    adapter: Arc<StubAdapter>,
    pub(super) parent: String,
    pub(super) store: DbTaskStore,
    pump: tokio::task::JoinHandle<()>,
    _data_dir: tempfile::TempDir,
}

impl Drop for Handoff {
    fn drop(&mut self) {
        self.pump.abort();
    }
}

impl Handoff {
    /// A parent mid-turn that has delegated one task, whose child is working.
    pub(super) async fn start(replay_ack: bool) -> (Self, DelegatedTask) {
        let handoff = Self::parent(replay_ack, None).await;
        let task = handoff.delegate(&handoff.parent, "claude").await;
        until(|| handoff.live().has_sink(&task.child_chat_id)).await;
        (handoff, task)
    }

    /// A parent mid-turn, beside a real Codex adapter when `codex` names its
    /// executable.
    pub(super) async fn parent(replay_ack: bool, codex: Option<String>) -> Self {
        let data_dir = tempfile::tempdir().unwrap();
        let db = crate::db::Db::spawn(|| {
            mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))
        })
        .unwrap();
        let ctx = Arc::new(
            AppCtx::test_builder(db, data_dir.path().to_owned())
                .build()
                .unwrap(),
        );
        let adapter = StubAdapter::live("claude");
        adapter
            .live
            .as_ref()
            .unwrap()
            .replay_ack
            .store(replay_ack, Ordering::SeqCst);
        let registry = &ctx.core.adapter_registry;
        registry.register(adapter.clone());
        if let Some(path) = codex.clone() {
            registry.register(Arc::new(CodexAdapter::default()));
            let stored = ctx
                .core
                .db
                .call(move |d| d.settings.set("provider", "codex.executablePath", &path));
            stored.await.unwrap();
        }
        registry.configure_refresh(Arc::new(Installed(codex)));
        registry.seed_static_snapshots();
        registry.allow_refresh();
        registry.refresh_all().await;
        let dir = data_dir.path().join("project");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().into_owned();
        let project = ctx
            .core
            .db
            .call(move |d| d.projects.create(&path, None))
            .await
            .unwrap();
        let chats = ctx.chat.chat_manager.clone();
        let parent = chats
            .create_chat(NewChat {
                project_id: project.id.clone(),
                adapter_id: "claude".into(),
                ..Default::default()
            })
            .await
            .unwrap()
            .id;
        chats
            .send_message(&parent, "work", None, None)
            .await
            .unwrap();
        let pump = ctx.chat.orchestration.spawn_event_loop();
        Self {
            store: DbTaskStore::new(ctx.core.db.clone()),
            ctx,
            adapter,
            parent,
            pump,
            _data_dir: data_dir,
        }
    }

    pub(super) async fn stop_event_pump(&mut self) {
        self.pump.abort();
        assert!((&mut self.pump).await.unwrap_err().is_cancelled());
    }

    pub(super) fn start_event_pump(&mut self) {
        self.pump = self.ctx.chat.orchestration.spawn_event_loop();
    }

    pub(super) fn live(&self) -> &LiveStub {
        self.adapter.live.as_deref().unwrap()
    }

    pub(super) async fn delegate(&self, parent: &str, adapter: &str) -> DelegatedTask {
        self.call(
            parent,
            "delegate_task",
            json!({"task": "Review the change", "adapterId": adapter}),
        )
        .await;
        let tasks = self.store.by_parent(parent, 10).await.unwrap();
        assert_eq!(tasks.len(), 1);
        tasks.into_iter().next().unwrap()
    }

    pub(super) async fn call(&self, chat_id: &str, name: &str, arguments: Value) -> Value {
        let result = self.reply(chat_id, name, arguments).await;
        assert_ne!(result["isError"], true, "{result}");
        result["structuredContent"].clone()
    }

    /// The call's raw result, an error included.
    pub(super) async fn reply(&self, chat_id: &str, name: &str, arguments: Value) -> Value {
        let svc = &self.ctx.chat.orchestration;
        let session = self
            .ctx
            .chat
            .chat_manager
            .get_session_for_chat(chat_id)
            .unwrap();
        let launch = svc.issue_launch(chat_id, session.id()).await;
        let caller = svc.credentials().resolve(launch.token.expose()).unwrap();
        let body = json!({
            "jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": name, "arguments": arguments},
        });
        let RpcReply::Response(reply) = svc.handle(&caller, body.to_string().as_bytes()).await
        else {
            panic!("{name} was not answered");
        };
        reply["result"].clone()
    }

    pub(super) async fn task(&self, id: &str) -> DelegatedTask {
        self.store.get(id).await.unwrap().unwrap()
    }

    /// Waits until `done` holds for the task, re-reading it from the DB.
    pub(super) async fn task_until(&self, id: &str, done: impl Fn(&DelegatedTask) -> bool) {
        let reached = poll_until(WAIT, POLL, async || done(&self.task(id).await)).await;
        assert!(reached.is_ok(), "task {id}: {:?}", self.task(id).await);
    }

    /// Delivers a `chat.updated` for `chat_id` and waits for the service's
    /// reaction (the task's advance, the chat's flush) to finish.
    pub(super) async fn announce(&self, chat_id: &str) {
        let chat = self.ctx.chat.chat_manager.get_chat(chat_id).unwrap();
        let event = DaemonEvent::ChatUpdated { chat, reason: None };
        self.ctx.chat.orchestration.on_event(&event).await;
    }

    /// Waits until the daemon has taken in the end of `chat_id`'s turn.
    pub(super) async fn until_idle(&self, chat_id: &str) {
        let chats = &self.ctx.chat.chat_manager;
        until(|| chats.get_chat(chat_id).unwrap().is_running != Some(true)).await;
    }

    /// The parent's maintenance claim, once no other flight holds the chat
    /// (as the idle compactor's next sweep would take it).
    pub(super) async fn hold_maintenance(&self) -> Box<dyn Send> {
        let chats = &self.ctx.chat.chat_manager;
        let mut hold = None;
        let claimed = poll_until(WAIT, POLL, async || {
            hold = chats.hold_maintenance(&self.parent);
            hold.is_some()
        })
        .await;
        assert!(claimed.is_ok(), "the parent never became claimable");
        hold.unwrap()
    }

    pub(super) fn end_turn(&self, chat_id: &str) {
        self.live().sink(chat_id).on_result(SessionResult {
            cut_off: None,
            total_cost_usd: None,
            usage: None,
            context_tokens: None,
            subtype: Some("success".into()),
            result: None,
            is_error: Some(false),
        });
    }

    /// Provider sends to the parent that carry the task's result.
    pub(super) fn result_sends(&self, task_id: &str) -> usize {
        self.live()
            .sent()
            .iter()
            .filter(|(chat, text)| *chat == self.parent && text.contains(task_id))
            .count()
    }

    pub(super) fn result_steers(&self) -> Vec<(String, Option<String>)> {
        self.live()
            .steered()
            .into_iter()
            .filter(|(chat, _, _)| *chat == self.parent)
            .map(|(_, text, uuid)| (text, uuid))
            .collect()
    }
}
