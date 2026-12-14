//! A test server with a facade-backed chat manager and a pre-created project/chat.

use mainframe_types::settings_kv::MemorySettings;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;

use dashmap::DashMap;
use mainframe_adapter_api::{Adapter, AdapterRegistry};
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_db::DatabaseManager;
use mainframe_server::chat_seams::{NoopLaunchStopper, NoopScopeTunnelStopper};
use mainframe_server::ctx::{AppCtx, GitFactory, Services};
use mainframe_server::db::Db;
use mainframe_server::{build_app, build_chat_manager, spawn_broadcast_pump};
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use mainframe_services::quota::{QuotaManager, QuotaManagerDeps};
use mainframe_types::events::DaemonEvent;
use tokio::net::TcpListener;

use super::{TestServer, WsClient};

/// A live facade session ready to drive: `chat_id` belongs to a real project
/// row, and `profile` is the adapter id its `/acp/{profile}` route serves.
pub struct FacadeServer {
    pub server: TestServer,
    pub chat_id: String,
    pub profile: String,
    pub project_id: String,
}

impl FacadeServer {
    /// The working directory every chat of this server reports: its project's root.
    pub fn cwd(&self) -> String {
        self.server.ctx.core.data_dir.to_string_lossy().into_owned()
    }

    /// A second chat under the same project/adapter — `acp_ws_slow_prompt.rs`'s
    /// cold-start-vs-cancel ordering test needs two independent sessions.
    pub async fn create_chat(&self) -> String {
        self.add_chat(&self.project_id, &self.profile, false).await
    }

    /// A chat row written straight to the database, for any project or adapter.
    pub async fn add_chat(&self, project_id: &str, adapter_id: &str, temporary: bool) -> String {
        let chat = mainframe_types::chat::NewChat {
            project_id: project_id.to_string(),
            adapter_id: adapter_id.to_string(),
            temporary,
            ..Default::default()
        };
        let db = &self.server.ctx.core.db;
        db.call(move |d| d.chats.create(&chat)).await.unwrap().id
    }
}

/// `adapter` is injected (not hardcoded to the mock) so the barrier adapter
/// (`support/barrier_adapter.rs`) can reuse this fixture without a second
/// harness.
pub async fn spawn_facade_server(adapter: Arc<dyn Adapter>) -> FacadeServer {
    spawn_facade_server_with(adapter, mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS).await
}

/// `heartbeat_interval_ms` shrinks the cadence so a test can observe several
/// ticks inside a bounded timeout (proof the socket loop is not stuck on a
/// blocked prompt).
pub async fn spawn_facade_server_with(
    adapter: Arc<dyn Adapter>,
    heartbeat_interval_ms: u64,
) -> FacadeServer {
    let profile = adapter.id().to_string();
    let data_dir = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let (broadcast, _keepalive) = tokio::sync::broadcast::channel::<DaemonEvent>(1024);
    let watcher_tx = broadcast.clone();
    let watcher = FileWatcherService::new(move |event| {
        let _ = watcher_tx.send(event);
    });
    let adapter_registry = Arc::new(AdapterRegistry::new());
    adapter_registry.register(adapter);
    let tracker = Arc::new(BackgroundTaskTracker::new());
    let facade_hub = Arc::new(mainframe_server::FacadeHub::default());
    mainframe_server::spawn_background_bridge(&facade_hub, &tracker);
    let quota_tx = broadcast.clone();
    let quota = Arc::new(QuotaManager::new(QuotaManagerDeps {
        settings: Arc::new(MemorySettings::default()),
        emit_event: Box::new(move |event| {
            let _ = quota_tx.send(event);
        }),
        now: None,
    }));

    let manager = build_chat_manager(mainframe_server::ChatManagerParams {
        db: db.clone(),
        adapters: Arc::clone(&adapter_registry),
        background_tasks: Arc::clone(&tracker),
        attachments: Arc::new(AttachmentStore::new(data_dir.path().join("attachments"))),
        push: Arc::new(PushService::new()),
        git: GitFactory,
        broadcast: broadcast.clone(),
        launch: Arc::new(NoopLaunchStopper),
        scope_tunnels: Arc::new(NoopScopeTunnelStopper),
        quota,
        claude_workflows: Arc::new(ClaudeWorkflowStore::new()),
        chat_surface: Some(facade_hub.as_chat_surface()),
        data_dir: data_dir.path().to_path_buf(),
    });

    let path = data_dir.path().to_string_lossy().into_owned();
    let project = db
        .call_blocking(move |d| d.projects.create(&path, None))
        .unwrap();
    let project_id = project.id.clone();
    let profile_for_chat = profile.clone();
    let chat = db
        .call_blocking(move |d| {
            d.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: profile_for_chat,
                ..Default::default()
            })
        })
        .unwrap();

    let ctx = Arc::new(
        AppCtx::test_builder(db, data_dir.path().to_path_buf())
            .git(GitFactory)
            .services(Services {
                attachments: Arc::new(AttachmentStore::new(data_dir.path().join("attachments"))),
                push: Arc::new(PushService::new()),
                watcher: Arc::new(watcher),
            })
            .broadcast(broadcast)
            .adapter_registry(adapter_registry)
            .background_tasks(tracker)
            .claude_workflows(Arc::new(ClaudeWorkflowStore::new()))
            .chat_manager(manager)
            .automations(None)
            .version("0.0.0-test".to_string())
            .port(0)
            .auth_secret(None)
            .resolved_path(mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"))
            .tunnel_url(Arc::new(std::sync::RwLock::new(None)))
            .ws_clients(Arc::new(DashMap::new()))
            .facade_hub(facade_hub)
            .facade_heartbeat_interval_ms(heartbeat_interval_ms)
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

    FacadeServer {
        server: TestServer {
            addr,
            ctx,
            data_dir,
        },
        chat_id: chat.id,
        profile,
        project_id,
    }
}

/// One chat-surface revision for `chat_id`, pushed straight at the hub by the
/// tests that check who is (and is not) subscribed to a session's fan-out.
/// Wraps the single message in a `full` `DisplayDelta` over a fresh
/// `DisplaySnapshot` — the shape `emit_display_for` emits.
pub fn revision_event(chat_id: &str, text: &str) -> mainframe_chat::chat_surface::ChatSurfaceEvent {
    let messages = vec![mainframe_types::display::DisplayMessage {
        id: "m1".to_string(),
        chat_id: chat_id.to_string(),
        r#type: mainframe_types::display::DisplayMessageType::Assistant,
        content: vec![mainframe_types::display::DisplayContent::Leaf(
            mainframe_types::content::LeafContent::Text {
                text: text.to_string(),
                parent_tool_use_id: None,
            },
        )],
        timestamp: "2026-09-14T00:00:00.000Z".to_string(),
        metadata: None,
    }];
    mainframe_chat::chat_surface::ChatSurfaceEvent::DisplayRevision {
        chat_id: chat_id.to_string(),
        delta: mainframe_display::DisplayDelta {
            full: true,
            changes: Vec::new(),
            len: messages.len(),
            snapshot: mainframe_display::DisplaySnapshot::new(messages),
            stats: mainframe_display::ProjectionStats::default(),
        },
        streaming: None,
    }
}

/// Open `/acp/{profile}` and negotiate with `options` as the Mainframe
/// opt-ins, returning the socket and the `initialize` result.
pub async fn connect(
    facade: &FacadeServer,
    options: serde_json::Value,
) -> (WsClient, serde_json::Value) {
    let path = format!("/acp/{}", facade.profile);
    let mut ws = WsClient::connect(facade.server.addr, &path, None)
        .await
        .unwrap();
    ws.send_json(&serde_json::json!({
        "jsonrpc": "2.0", "id": 0, "method": "initialize",
        "params": { "protocolVersion": 2, "info": { "name": "plain", "version": "1" },
            "capabilities": { "_meta": { "_mainframe.dev": options } } }
    }))
    .await;
    let reply = read_until(&mut ws, |frame| frame["id"] == serde_json::json!(0)).await;
    (ws, reply["result"].clone())
}

/// Send one request and return its reply, discarding the frames before it.
pub async fn request(
    ws: &mut WsClient,
    id: i64,
    method: &str,
    params: serde_json::Value,
) -> serde_json::Value {
    let frame =
        serde_json::json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    ws.send_json(&frame).await;
    read_until(ws, |frame| frame["id"] == serde_json::json!(id)).await
}

/// Make `chat_id` active on `ws` with a history-free `session/resume` under
/// request id `id`, discarding every frame through its reply. A connection
/// that opted into no notifications gets nothing after it unless a gate is open.
pub async fn activate(ws: &mut WsClient, facade: &FacadeServer, chat_id: &str, id: i64) {
    ws.send_json(&serde_json::json!({
        "jsonrpc": "2.0", "id": id, "method": "session/resume",
        "params": { "sessionId": chat_id, "cwd": facade.cwd() }
    }))
    .await;
    let reply = read_until(ws, |frame| frame["id"] == serde_json::json!(id)).await;
    assert!(reply.get("result").is_some(), "activation failed: {reply}");
}

/// Read frames until one satisfies `wanted`, failing after five seconds.
pub async fn read_until(
    ws: &mut WsClient,
    mut wanted: impl FnMut(&serde_json::Value) -> bool,
) -> serde_json::Value {
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        loop {
            let frame = ws.read_event().await;
            if wanted(&frame) {
                return frame;
            }
        }
    })
    .await
    .expect("the wanted frame arrives")
}

/// A `Bash` permission request under `request_id`.
pub fn permission(request_id: &str) -> mainframe_types::adapter::ControlRequest {
    serde_json::from_value(serde_json::json!({
        "requestId": request_id, "toolName": "Bash", "toolUseId": "tool:1",
        "input": { "command": "ls" }, "suggestions": []
    }))
    .unwrap()
}

/// The result an interrupted turn ends with.
pub fn interrupted() -> mainframe_types::adapter::SessionResult {
    turn_result("interrupted")
}

/// The result a turn that did its work ends with.
pub fn completed() -> mainframe_types::adapter::SessionResult {
    turn_result("success")
}

fn turn_result(subtype: &str) -> mainframe_types::adapter::SessionResult {
    serde_json::from_value(serde_json::json!({
        "subtype": subtype, "total_cost_usd": 0.0,
        "usage": { "input_tokens": 1, "output_tokens": 1 }
    }))
    .unwrap()
}
