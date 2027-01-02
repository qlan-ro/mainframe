use super::*;
use crate::automations_deps::ChatManagerPort;
use crate::credentials::CredentialService;
use crate::orchestration_deps::{EngineAutomations, OrchestrationParts};
use crate::own_files::OwnFiles;
use mainframe_automations::AutomationsEngine;
use mainframe_automations::credentials::build_credential_store;
use mainframe_chat::chat_manager::ChatManager;
use resources::Resources;

pub(super) async fn assemble(
    bound: BoundBootstrap,
    resources: Resources,
) -> Result<Daemon, BootError> {
    let quota = quota(&bound, &resources).await;
    let facade = Arc::new(
        crate::FacadeHub::default()
            .with_history_tails(bound.input.paths.data_dir.join("cache/transcript-tails")),
    );
    crate::acp_ws::spawn_background_bridge(&facade, &resources.background_tasks);
    let chats = chats(&bound, &resources, &quota, &facade);
    facade.attach_history_refresh(&chats);
    let ws_clients = attach_viewers(&chats, &facade);
    chats.recover_stale_working_state();
    chats.sweep_unreferenced_fork_snapshots().await;
    let credentials = credentials(&bound).await;
    let orchestration = orchestration(&bound, &resources, &chats, &credentials);
    let orchestration_events = orchestration.spawn_event_loop();
    let automations = automations(&bound, &resources, &chats, &credentials).await;
    if let Some(engine) = &automations {
        orchestration.attach_automations(Arc::new(EngineAutomations::new(
            engine.clone(),
            chats.clone(),
            bound.db.clone(),
        )));
    }
    let plugins = plugins(&bound, &resources, &automations).await;
    let builder = context_builder(&bound, &resources)
        .ws_clients(ws_clients)
        .facade_hub(facade)
        .chat_manager(chats)
        .orchestration(orchestration)
        .automations(automations)
        .credentials(credentials)
        .plugin_manager(plugins)
        .quota(quota.clone());
    let ctx = Arc::new(builder.build()?);
    Ok(Daemon {
        ctx,
        listeners: bound.listeners,
        config: bound.input.config,
        handles: DaemonHandles {
            child_registry: resources.child_registry,
            quota_manager: quota,
            orchestration_events,
            keepalive: resources._keepalive_rx,
        },
        _data_folder: bound.data_folder,
    })
}

fn orchestration(
    bound: &BoundBootstrap,
    r: &Resources,
    chats: &Arc<ChatManager>,
    credentials: &Arc<CredentialService>,
) -> Arc<mainframe_orchestration::OrchestrationService> {
    let input = &bound.input;
    let service = build_orchestration(
        chats.clone(),
        bound.db.clone(),
        r.adapters.clone(),
        r.broadcast.clone(),
        OrchestrationParts {
            version: &input.version,
            daemon_port: input.config.port,
            own_files: own_files(bound),
            attachments: r.services.attachments.clone(),
            resolved_path: input.resolved_path.clone(),
            credentials: Some(credentials.clone()),
        },
    );
    crate::wiring::computer::attach(
        &service,
        &bound.db,
        &input.paths.data_dir,
        &input.version,
        crate::wiring::computer::announce(r.broadcast.clone(), chats),
    );
    service
}

/// The idle display release's view of who is looking at a chat: facade
/// sessions, event-socket subscriptions and orchestration waits (whose start
/// and end also count as use). Returns the socket registry the context shares.
fn attach_viewers(
    chats: &Arc<ChatManager>,
    facade: &Arc<crate::FacadeHub>,
) -> crate::websocket::WsClients {
    let ws_clients: crate::websocket::WsClients = Arc::new(dashmap::DashMap::new());
    chats.attach_viewers(Arc::new(crate::chat_viewers::DaemonChatViewers::new(
        facade.clone(),
        ws_clients.clone(),
    )));
    let watched_chats = Arc::downgrade(chats);
    mainframe_orchestration::waiter::on_watch_activity(move |chat_id| {
        if let Some(chats) = watched_chats.upgrade() {
            chats.note_viewing(chat_id);
        }
    });
    ws_clients
}

async fn quota(bound: &BoundBootstrap, resources: &Resources) -> Arc<QuotaManager> {
    let emit = resources.broadcast.clone();
    let quota = Arc::new(QuotaManager::new(QuotaManagerDeps {
        settings: Arc::new(bound.db.clone()),
        now: None,
        emit_event: Box::new(move |event| {
            let _ = emit.send(event);
        }),
    }));
    initialize_quota(
        &quota,
        &resources.adapters,
        &bound.db,
        &bound.input.resolved_path,
    )
    .await;
    quota
}

fn chats(
    bound: &BoundBootstrap,
    r: &Resources,
    quota: &Arc<QuotaManager>,
    facade: &Arc<crate::FacadeHub>,
) -> Arc<ChatManager> {
    build_chat_manager(crate::ChatManagerParams {
        db: bound.db.clone(),
        adapters: r.adapters.clone(),
        background_tasks: r.background_tasks.clone(),
        attachments: r.services.attachments.clone(),
        push: r.services.push.clone(),
        git: GitFactory,
        broadcast: r.broadcast.clone(),
        launch: Arc::new(RegistryLaunchStopper::new(r.launch_registry.clone())),
        scope_tunnels: Arc::new(RegistryScopeTunnelStopper::new(
            r.port_tunnels.clone(),
            bound.db.clone(),
        )),
        quota: quota.clone(),
        claude_workflows: r.claude_workflows.clone(),
        chat_surface: Some(facade.as_chat_surface()),
        data_dir: bound.input.paths.data_dir.clone(),
    })
}

async fn credentials(bound: &BoundBootstrap) -> Arc<CredentialService> {
    let data_dir = &bound.input.paths.data_dir;
    let store = build_credential_store(data_dir).await;
    CredentialService::start(bound.db.clone(), store, data_dir).await
}

fn own_files(bound: &BoundBootstrap) -> OwnFiles {
    let paths = &bound.input.paths;
    OwnFiles::new([&paths.data_dir, &paths.config_dir].map(Clone::clone))
}

async fn automations(
    bound: &BoundBootstrap,
    r: &Resources,
    chats: &Arc<ChatManager>,
    credentials: &CredentialService,
) -> Option<Arc<AutomationsEngine>> {
    let engine = build_automations_engine(
        bound.db.clone(),
        ChatManagerPort::new(chats.clone(), r.adapters.clone()),
        r.broadcast.clone(),
        r.services.push.clone(),
        GitFactory,
        credentials.for_automations(),
        own_files(bound),
    )
    .await;
    if let Some(engine) = &engine
        && let Err(err) = engine.start().await
    {
        tracing::error!(error = %err, "failed to start the automations engine");
    }
    engine
}

async fn plugins(
    bound: &BoundBootstrap,
    r: &Resources,
    automations: &Option<Arc<AutomationsEngine>>,
) -> Arc<PluginManager> {
    let broadcast = r.broadcast.clone();
    let emit: EmitSink = Arc::new(move |event| {
        let _ = broadcast.send(event);
    });
    let github: Option<Arc<dyn GitHubIssues>> = automations.as_ref().and_then(|engine| {
        match github_issues_port::DaemonGitHubIssuesPort::new(engine.credentials()) {
            Ok(port) => Some(Arc::new(port) as Arc<dyn GitHubIssues>),
            Err(err) => {
                tracing::error!(error = %err, "github issues port unavailable: HTTP client build failed");
                None
            }
        }
    });
    let manager = Arc::new(PluginManager::new(PluginManagerDeps {
        host_db: Arc::new(DaemonPluginHostDb::new(
            bound.db.clone(),
            r.adapters.clone(),
        )),
        emit,
        github,
    }));
    if let Err(err) =
        builtin_plugins::load_builtin_plugins(&manager, &bound.input.paths.data_dir).await
    {
        tracing::error!(error = %err, "failed to load builtin plugins");
    }
    manager
}

fn context_builder(bound: &BoundBootstrap, r: &Resources) -> crate::ctx::AppCtxBuilder {
    let input = &bound.input;
    let lsp = LspRegistry::new().with_resolved_path(input.resolved_path.clone());
    AppCtx::builder(bound.db.clone(), input.paths.data_dir.clone())
        .config_dir(input.paths.config_dir.clone())
        .git(GitFactory)
        .services(r.services.clone())
        .broadcast(r.broadcast.clone())
        .version(input.version.clone())
        .port(input.config.port)
        .auth_secret(input.auth_secret.clone())
        .strict_auth(input.strict_auth)
        .page_origins(input.page_origins.clone())
        .gateway_key(input.gateway.as_ref().map(|gateway| gateway.key.clone()))
        .resolved_path(input.resolved_path.clone())
        .tunnel_url(Arc::new(RwLock::new(None)))
        .facade_heartbeat_interval_ms(mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS)
        .adapter_registry(r.adapters.clone())
        .background_tasks(r.background_tasks.clone())
        .claude_workflows(r.claude_workflows.clone())
        .launch_registry(r.launch_registry.clone())
        .tunnel_manager(r.tunnel_manager.clone())
        .port_tunnels(r.port_tunnels.clone())
        .lsp_manager(Arc::new(LspManager::new(lsp)))
}

async fn initialize_quota(
    quota: &Arc<QuotaManager>,
    adapters: &AdapterRegistry,
    db: &Db,
    path: &mainframe_runtime::ResolvedPath,
) {
    register_quota_sources(quota, adapters, db, path);
    quota.load_from_disk().await;
}

#[cfg(test)]
#[path = "quota_tests.rs"]
mod quota_tests;
