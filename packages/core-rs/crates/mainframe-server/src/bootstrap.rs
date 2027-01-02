use std::future::Future;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use crate::cors_origin::PageOrigins;
use crate::ctx::{AppCtx, GitFactory, Services};
use crate::db::Db;
use crate::wiring::plugin_host_db::DaemonPluginHostDb;
use crate::{
    RegistryLaunchStopper, RegistryScopeTunnelStopper, build_app, build_automations_engine,
    build_chat_manager, build_orchestration, spawn_broadcast_pump,
};
use mainframe_adapter_api::AdapterRegistry;
use mainframe_adapter_claude::adapter::ClaudeAdapter;
use mainframe_adapter_codex::CodexAdapter;
use mainframe_background_tasks::liveness::start_liveness_scheduler;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_claude_workflows::{bridge::spawn_workflow_run_bridge, store::ClaudeWorkflowStore};
use mainframe_launch::{
    BroadcastFn, ChildRegistryPort, FileChildRegistry, LaunchRegistry, PortTunnelRegistry,
    TunnelManager, default_sweep_deps, shutdown_launches_and_tunnels, sweep_stray_children,
};
use mainframe_lsp::{LspManager, LspRegistry};
use mainframe_plugins::manager::PluginManagerDeps;
use mainframe_plugins::{EmitSink, GitHubIssues, PluginManager};
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use mainframe_services::quota::{
    QuotaManager, QuotaManagerDeps, QuotaPullScheduler, QuotaPullSchedulerDeps,
};
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast;
use tracing::info;

use crate::wiring::events::{spawn_task_event_bridge, spawn_work_ended_bridge};
use crate::wiring::quota::register_quota_sources;
use crate::wiring::reconcile::{spawn_reconcile, spawn_worktree_backfill};
use crate::wiring::refresh::DaemonRefreshDeps;
use crate::wiring::shutdown::Listeners;
use crate::wiring::{builtin_plugins, e2e_mock, github_issues_port};
use crate::worker_role::Gateway;
use mainframe_runtime::config::{BootPaths, MainframeConfig};

mod assemble;
pub(crate) mod boot_tunnel;
mod data_folder;
mod lifecycle;
mod resources;
mod running;
pub use lifecycle::ReadyDaemon;

#[derive(Debug, thiserror::Error)]
pub enum BootError {
    #[error("configuration: {0}")]
    Configuration(String),
    #[error(transparent)]
    Context(#[from] crate::ctx::BuildError),
    #[error("listener: {0}")]
    Listener(#[from] std::io::Error),
    #[error("database: {0}")]
    Database(#[from] mainframe_db::DbError),
    #[error(
        "{holder} already works in the data folder {}. Quit it first, or set MAINFRAME_DATA_DIR to another folder.",
        folder.display()
    )]
    DataFolderInUse { holder: String, folder: PathBuf },
}

pub struct Bootstrap {
    config: MainframeConfig,
    paths: BootPaths,
    resolved_path: mainframe_runtime::ResolvedPath,
    auth_secret: Option<String>,
    strict_auth: bool,
    page_origins: PageOrigins,
    gateway: Option<Gateway>,
    version: String,
    in_app: bool,
}

pub struct BoundBootstrap {
    input: Bootstrap,
    listeners: Listeners,
    db: Db,
    data_folder: data_folder::DataFolder,
}

impl Bootstrap {
    pub fn new(
        config: MainframeConfig,
        paths: BootPaths,
        resolved_path: mainframe_runtime::ResolvedPath,
        auth_secret: Option<String>,
        version: String,
    ) -> Self {
        Self {
            config,
            paths,
            resolved_path,
            auth_secret,
            strict_auth: false,
            page_origins: PageOrigins::default(),
            gateway: None,
            version,
            in_app: false,
        }
    }

    pub fn strict_auth(mut self, strict: bool) -> Self {
        self.strict_auth = strict;
        self
    }

    pub fn page_origins(mut self, origins: PageOrigins) -> Self {
        self.page_origins = origins;
        self
    }

    pub fn gateway(mut self, gateway: Option<Gateway>) -> Self {
        self.gateway = gateway;
        self
    }

    /// Whether the desktop app runs this daemon.
    pub fn in_app(mut self, in_app: bool) -> Self {
        self.in_app = in_app;
        self
    }

    /// How a second daemon on the same data folder names this one.
    fn holder(&self) -> String {
        if self.in_app {
            return "The Mainframe app".to_owned();
        }
        let (pid, port) = (std::process::id(), self.config.port);
        format!("mainframe-daemon (process {pid}, port {port})")
    }

    pub async fn bind(self) -> Result<BoundBootstrap, BootError> {
        mainframe_chat::chat_manager::validate_idle_compaction_config()
            .map_err(|e| BootError::Configuration(e.to_string()))?;
        info!(data_dir = %self.paths.data_dir.display(), "data directory");
        let paths = self.paths.clone();
        let holder = self.holder();
        let (listener, opened) =
            crate::wiring::startup::bind_before_database(self.config.port, move || {
                let folder = data_folder::claim(&paths, &holder)?;
                let db = Db::spawn(move || {
                    mainframe_db::DatabaseManager::new(&paths.db_path, &paths.legacy_db_path)
                })?;
                Ok::<_, BootError>((db, folder))
            })
            .await?;
        let (db, data_folder) = opened?;
        let gateway = match &self.gateway {
            Some(gateway) => Some(crate::wiring::gateway_socket::bind(&gateway.socket).await?),
            None => None,
        };
        Ok(BoundBootstrap {
            input: self,
            listeners: Listeners {
                tcp: listener,
                gateway,
            },
            db,
            data_folder,
        })
    }
}

impl BoundBootstrap {
    pub async fn build(self) -> Result<Daemon, BootError> {
        let resources = resources::Resources::new(&self).await;
        running::Running::among(&resources)
            .stopped_by_panic(assemble::assemble(self, resources))
            .await
    }
}

pub struct Daemon {
    pub ctx: Arc<AppCtx>,
    listeners: Listeners,
    config: MainframeConfig,
    handles: DaemonHandles,
    _data_folder: data_folder::DataFolder,
}

struct DaemonHandles {
    child_registry: Arc<dyn ChildRegistryPort>,
    quota_manager: Arc<QuotaManager>,
    orchestration_events: tokio::task::JoinHandle<()>,
    keepalive: broadcast::Receiver<DaemonEvent>,
}
