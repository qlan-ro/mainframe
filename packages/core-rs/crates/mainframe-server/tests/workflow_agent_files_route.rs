//! `GET /api/chats/{id}/workflow-runs/{runId}/agents/{agentId}`: one workflow
//! agent's saved files, found from the chat's Claude session through the run
//! and agent ids, laid out as the CLI writes them.
#![allow(clippy::too_many_lines, reason = "Test assertions and scenarios")]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_types::settings_kv::MemorySettings;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;

use dashmap::DashMap;
use mainframe_adapter_api::AdapterRegistry;
use mainframe_adapter_claude::transcript::get_session_jsonl_path;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_db::DatabaseManager;
use mainframe_server::ctx::{AppCtx, Services};
use mainframe_server::{
    Db, GitFactory, build_app, build_chat_manager, chat_seams::NoopLaunchStopper,
    chat_seams::NoopScopeTunnelStopper, spawn_broadcast_pump,
};
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use mainframe_services::quota::{QuotaManager, QuotaManagerDeps};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::net::TcpListener;

/// `get_session_jsonl_path` always derives under the real `~/.claude/projects`
/// tree (`transcript.rs`'s own seam), so scenarios with an on-disk record write
/// there and clean up on drop, even on panic.
struct RemoveDirOnDrop(String);
impl Drop for RemoveDirOnDrop {
    fn drop(&mut self) {
        if let Err(error) = std::fs::remove_dir_all(&self.0) {
            tracing::warn!(%error, "best-effort operation failed");
        }
    }
}

struct Harness {
    ctx: Arc<AppCtx>,
    addr: SocketAddr,
    store: Arc<ClaudeWorkflowStore>,
    chat_id: String,
    project_path: String,
    _data_dir: TempDir,
}

async fn harness(session_id: &str) -> Harness {
    let data_dir = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let (broadcast, _keepalive) = tokio::sync::broadcast::channel::<DaemonEvent>(64);
    let watcher_tx = broadcast.clone();
    let watcher = FileWatcherService::new(move |event| {
        let _ = watcher_tx.send(event);
    });
    let tracker = Arc::new(BackgroundTaskTracker::new());
    let store = Arc::new(ClaudeWorkflowStore::new());
    let attachments = Arc::new(AttachmentStore::new(data_dir.path().join("attachments")));
    let push = Arc::new(PushService::new());
    let quota = Arc::new(QuotaManager::new(QuotaManagerDeps {
        settings: Arc::new(MemorySettings::default()),
        emit_event: Box::new(|_| {}),
        now: None,
    }));

    let project_path = data_dir.path().to_string_lossy().into_owned();
    let project = db
        .call_blocking({
            let project_path = project_path.clone();
            move |d| d.projects.create(&project_path, None)
        })
        .unwrap();
    let chat = db
        .call_blocking({
            let project_id = project.id.clone();
            move |d| {
                d.chats.create(&mainframe_types::chat::NewChat {
                    project_id,
                    adapter_id: "claude".to_string(),
                    ..Default::default()
                })
            }
        })
        .unwrap();
    db.call_blocking({
        let chat_id = chat.id.clone();
        let session_id = session_id.to_string();
        move |d| {
            d.chats.update(
                &chat_id,
                &ChatPatch {
                    vendor_session_id: Some(session_id),
                    ..Default::default()
                },
            )
        }
    })
    .unwrap();

    let manager = build_chat_manager(mainframe_server::ChatManagerParams {
        db: db.clone(),
        adapters: Arc::new(AdapterRegistry::new()),
        background_tasks: Arc::clone(&tracker),
        attachments: Arc::clone(&attachments),
        push: Arc::clone(&push),
        git: GitFactory,
        broadcast: broadcast.clone(),
        launch: Arc::new(NoopLaunchStopper),
        scope_tunnels: Arc::new(NoopScopeTunnelStopper),
        quota,
        claude_workflows: Arc::clone(&store),
        chat_surface: None,
        data_dir: data_dir.path().to_path_buf(),
    });

    let ctx = Arc::new(
        AppCtx::test_builder(db, data_dir.path().to_path_buf())
            .git(GitFactory)
            .services(Services {
                attachments,
                push,
                watcher: Arc::new(watcher),
            })
            .broadcast(broadcast)
            .adapter_registry(Arc::new(AdapterRegistry::new()))
            .background_tasks(tracker)
            .claude_workflows(Arc::clone(&store))
            .chat_manager(manager)
            .automations(None)
            .version("0.0.0-test".to_string())
            .port(0)
            .auth_secret(None)
            .resolved_path(mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"))
            .tunnel_url(Arc::new(std::sync::RwLock::new(None)))
            .ws_clients(Arc::new(DashMap::new()))
            .facade_hub(Arc::new(mainframe_server::FacadeHub::default()))
            .facade_heartbeat_interval_ms(mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS)
            .build()
            .unwrap(),
    );
    spawn_broadcast_pump(Arc::clone(&ctx));

    let app = build_app(Arc::clone(&ctx));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let served = ctx.clone();
    tokio::spawn(async move {
        let _ = served;
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
    });

    Harness {
        ctx,
        addr,
        store,
        chat_id: chat.id,
        project_path,
        _data_dir: data_dir,
    }
}

impl Harness {
    fn http_url(&self, path: &str) -> String {
        format!("http://{}{}", self.addr, path)
    }

    async fn agent(&self, run_id: &str, agent_id: &str) -> (u16, Value) {
        let url = self.http_url(&format!(
            "/api/chats/{}/workflow-runs/{run_id}/agents/{agent_id}",
            self.chat_id
        ));
        let response = reqwest::get(url).await.unwrap();
        let status = response.status().as_u16();
        (status, response.json().await.unwrap())
    }
}

const SESSION: &str = "wf-agent-route-session";
const RUN: &str = "wf_route1234-abc";

/// Writes the run's directory under the chat's session, the way the CLI does.
fn write_run_files(project_path: &str) -> RemoveDirOnDrop {
    let derived = get_session_jsonl_path(SESSION, project_path);
    let run_dir = Path::new(&derived.project_dir)
        .join(SESSION)
        .join("subagents")
        .join("workflows")
        .join(RUN);
    std::fs::create_dir_all(&run_dir).unwrap();
    let journal = [
        json!({"type": "launched"}),
        json!({"type": "started", "agentId": "abc123", "key": "k", "label": "review", "phase": "Review"}),
        json!({"type": "result", "agentId": "abc123", "key": "k", "result": "All good", "toolsUsed": []}),
        json!({"type": "started", "agentId": "def456", "key": "k2", "label": "review", "phase": "Review"}),
    ];
    let journal: String = journal.iter().map(|line| format!("{line}\n")).collect();
    std::fs::write(run_dir.join("journal.jsonl"), journal).unwrap();
    let prompt =
        json!({"type": "user", "message": {"role": "user", "content": "Review the change"}});
    std::fs::write(run_dir.join("agent-abc123.jsonl"), format!("{prompt}\n")).unwrap();
    RemoveDirOnDrop(derived.project_dir)
}

#[tokio::test]
async fn an_agent_route_reads_the_saved_files_of_that_agent() {
    let h = harness(SESSION).await;
    let _guard = write_run_files(&h.project_path);
    let (status, saved) = h.agent(RUN, "abc123").await;
    assert_eq!(status, 200);
    assert_eq!(saved["data"]["files"], "saved");
    assert_eq!(saved["data"]["prompt"], "Review the change");
    assert_eq!(saved["data"]["started"], true);
    assert_eq!(saved["data"]["result"], "All good");

    let (_, missing) = h.agent(RUN, "def456").await;
    assert_eq!(missing["data"]["files"], "agentFileMissing");
    assert_eq!(missing["data"]["started"], true);
    assert!(missing["data"].get("result").is_none());

    let (_, older) = h.agent("wf_older-run", "abc123").await;
    assert_eq!(older["data"]["files"], "runFilesMissing");

    let (status, _) = h.agent("not-a-run", "abc123").await;
    assert_eq!(status, 400);
    let _ = &h.ctx;
    let _ = &h.store;
}

#[tokio::test]
async fn an_agent_from_before_a_cleared_context_keeps_its_saved_files() {
    let h = harness(SESSION).await;
    let _guard = write_run_files(&h.project_path);
    let id = h.chat_id.clone();
    let cleared = h
        .ctx
        .core
        .db
        .call(move |db| db.segments.record_native_id(&id, "wf-after-clear", None));
    cleared.await.unwrap();

    let (status, saved) = h.agent(RUN, "abc123").await;
    assert_eq!(status, 200);
    assert_eq!(saved["data"]["files"], "saved");
}
