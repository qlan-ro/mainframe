//! `AppCtx` — the Arc-shared application context every route module and the WS
//! layer read.

use mainframe_types::sync::RwLockExt as _;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use axum::http::HeaderMap;
use axum::http::header::ORIGIN;
use mainframe_adapter_api::AdapterRegistry;
use mainframe_automations::AutomationsEngine;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_chat::chat_manager::ChatManager;
use mainframe_claude_workflows::store::ClaudeWorkflowStore;
use mainframe_launch::{LaunchRegistry, PortTunnelRegistry, TunnelManager};
use mainframe_lsp::LspManager;
use mainframe_orchestration::OrchestrationService;
use mainframe_plugins::PluginManager;
use mainframe_runtime::ResolvedPath;
use mainframe_runtime::auth::gateway_key::GatewayKey;
use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use mainframe_services::quota::QuotaService;
use mainframe_types::events::DaemonEvent;
use tokio::sync::broadcast;

use crate::acp_ws::{FacadeHub, PromptDesk};
use crate::cors_origin::PageOrigins;
use crate::db::Db;
use crate::net::is_loopback_request;
use crate::own_files::OwnFiles;
use crate::websocket::WsClients;

/// Stateless per-project `GitService` factory (the contract's `git` handle).
/// `GitService::for_project` carries no shared state, and per-project write
/// serialization uses the module-level lock in `mainframe_git`, so this is a
/// zero-sized entry point — route modules call `ctx.core.git.for_project(path)`.
#[derive(Clone, Copy, Default)]
pub struct GitFactory;

impl GitFactory {
    /// Build a `GitService` scoped to `project_path`; route handlers call this
    /// per request.
    pub fn for_project(&self, project_path: impl Into<String>) -> mainframe_git::GitService {
        mainframe_git::GitService::for_project(project_path)
    }
}

/// The cross-cutting daemon service handles. `commands` and
/// `provider-config` are free functions over the db, not stored handles, so they
/// have no field here — route modules call them with `ctx.core.db`.
#[derive(Clone)]
pub struct Services {
    pub attachments: Arc<AttachmentStore>,
    pub push: Arc<PushService>,
    pub watcher: Arc<FileWatcherService>,
}

pub struct AppCtx {
    pub core: CoreCtx,
    pub chat: ChatCtx,
    pub infra: InfraCtx,
    pub services: ServicesCtx,
}

pub struct CoreCtx {
    pub db: Db,
    pub git: GitFactory,
    pub broadcast: broadcast::Sender<DaemonEvent>,
    pub adapter_registry: Arc<AdapterRegistry>,
    pub background_tasks: Arc<BackgroundTaskTracker>,
    pub claude_workflows: Arc<ClaudeWorkflowStore>,
    pub data_dir: PathBuf,
    pub own_files: OwnFiles,
    pub version: String,
    pub port: u16,
    pub auth_secret: Option<String>,
    /// No loopback bypass: every caller but the exempt paths needs a token.
    pub strict_auth: bool,
    pub page_origins: PageOrigins,
    /// Set on a project workspace: only its gateway may call this daemon.
    pub gateway_key: Option<GatewayKey>,
    /// A personal worker, not a project workspace or shared bot daemon: only
    /// here may a private specialist have no project.
    pub personal_worker: bool,
    pub resolved_path: ResolvedPath,
}

pub struct ChatCtx {
    pub chat_manager: Arc<ChatManager>,
    pub facade_hub: Arc<FacadeHub>,
    pub prompts: Arc<PromptDesk>,
    pub facade_heartbeat_interval_ms: u64,
    pub orchestration: Arc<OrchestrationService>,
    pub commands: Arc<crate::acp_ws::SessionCommands>,
    /// Serializes opening each bot's conversation and each consult request.
    pub bot_locks: mainframe_runtime::sync::KeyedMutex,
    pub(crate) worktree_space: crate::routes::worktree::SpaceReport,
}

impl ChatCtx {
    pub(crate) fn new(
        chat_manager: Arc<ChatManager>,
        facade_hub: Arc<FacadeHub>,
        orchestration: Arc<OrchestrationService>,
        facade_heartbeat_interval_ms: u64,
    ) -> Self {
        Self {
            prompts: Arc::new(PromptDesk::for_chats(
                chat_manager.clone(),
                facade_hub.clone(),
            )),
            chat_manager,
            facade_hub,
            facade_heartbeat_interval_ms,
            orchestration,
            commands: Arc::default(),
            bot_locks: Default::default(),
            worktree_space: Default::default(),
        }
    }
}

pub struct InfraCtx {
    pub(crate) tunnel_boot: tokio::sync::RwLock<()>,
    pub(crate) tunnel_switch: crate::routes::tunnel::order::TunnelSwitch,
    /// The address a pairing opened and closes again.
    pub(crate) pairing_tunnel: crate::routes::tunnel::pairing::PairingTunnel,
    pub launch_registry: Arc<LaunchRegistry>,
    pub tunnel_manager: Arc<TunnelManager>,
    pub port_tunnels: Arc<PortTunnelRegistry>,
    pub lsp_manager: Arc<LspManager>,
    pub plugin_manager: Arc<PluginManager>,
    pub ws_clients: WsClients,
    /// The id of each paired device as it is removed. Its open sockets end.
    pub(crate) removed_devices: broadcast::Sender<String>,
    pub tunnel_url: Arc<RwLock<Option<String>>>,
}

pub struct ServicesCtx {
    pub attachments: Arc<AttachmentStore>,
    pub push: Arc<PushService>,
    pub watcher: Arc<FileWatcherService>,
    pub automations: Option<Arc<AutomationsEngine>>,
    /// Always there in a daemon; a test sets it when it needs credentials.
    pub credentials: Option<Arc<crate::credentials::CredentialService>>,
    pub quota: Arc<dyn QuotaService>,
    pub cli_updates: Arc<crate::cli_update::CliUpdateManager>,
    pub provider_setup: Arc<crate::provider_setup::ProviderSetup>,
    pub voice: Arc<crate::voice::VoiceService>,
}

mod builder;
pub use builder::{AppCtxBuilder, BuildError};

impl CoreCtx {
    /// False for a caller on this computer, whom the auth layer lets in without a token
    /// unless the daemon is strict.
    pub(crate) fn needs_token(&self, peer: SocketAddr, headers: &HeaderMap) -> bool {
        self.auth_secret.is_some() && (self.strict_auth || !is_loopback_request(peer, headers))
    }

    /// Whether the request comes from a page of ours, or from no page at all.
    pub(crate) fn sent_by_own_page(&self, peer: SocketAddr, headers: &HeaderMap) -> bool {
        let needs_token = self.needs_token(peer, headers);
        headers.get_all(ORIGIN).iter().all(|origin| {
            let origin = origin.to_str();
            origin.is_ok_and(|origin| self.page_origins.allows(origin, needs_token))
        })
    }
}

impl AppCtx {
    pub fn builder(db: Db, data_dir: PathBuf) -> AppCtxBuilder {
        AppCtxBuilder::new(db, data_dir)
    }
    #[cfg(any(test, feature = "test-support"))]
    pub fn test_builder(db: Db, data_dir: PathBuf) -> AppCtxBuilder {
        let mut builder = AppCtxBuilder::new(db, data_dir);
        builder.test_defaults = true;
        builder
    }
    pub async fn require_chat(
        &self,
        id: &str,
    ) -> Result<mainframe_types::chat::Chat, crate::respond::ApiError> {
        let id = id.to_string();
        self.core
            .db
            .call(move |db| db.chats.get(&id))
            .await?
            .ok_or_else(crate::respond::ApiError::chat_not_found)
    }

    pub async fn require_project(
        &self,
        id: &str,
    ) -> Result<mainframe_types::chat::Project, crate::respond::ApiError> {
        let id = id.to_string();
        self.core
            .db
            .call(move |db| db.projects.get(&id))
            .await?
            .ok_or_else(crate::respond::ApiError::project_not_found)
    }

    /// Read the current `/health` tunnel URL.
    pub fn tunnel_url(&self) -> Option<String> {
        self.infra.tunnel_url.read_recover().clone()
    }

    /// The mutator the tunnel routes call after start/stop.
    pub fn set_tunnel_url(&self, url: Option<String>) {
        *self.infra.tunnel_url.write_recover() = url;
    }

    pub async fn resolve_scope(
        &self,
        project_id: &str,
        chat_id: Option<&str>,
    ) -> Result<mainframe_services::workspace::ScopePath, mainframe_services::workspace::ScopeError>
    {
        resolve_scope(&self.core.db, project_id, chat_id).await
    }

    pub async fn effective_path(&self, project_id: &str, chat_id: Option<&str>) -> Option<String> {
        match self.resolve_scope(project_id, chat_id).await {
            Ok(scope) => Some(scope.path),
            Err(error) => {
                tracing::debug!(%error, "scope unavailable");
                None
            }
        }
    }
}

/// The directory a project's file APIs read: the chat's worktree, or the project root.
pub(crate) async fn resolve_scope(
    db: &Db,
    project_id: &str,
    chat_id: Option<&str>,
) -> Result<mainframe_services::workspace::ScopePath, mainframe_services::workspace::ScopeError> {
    let pid = project_id.to_owned();
    let cid = chat_id.map(str::to_owned);
    let scope = db
        .call(move |db| {
            Ok(mainframe_services::workspace::resolve_scope(
                db,
                &pid,
                cid.as_deref(),
            ))
        })
        .await??;
    mainframe_services::workspace::check_scope_presence(scope).await
}

#[cfg(test)]
impl AppCtx {
    pub(crate) fn test_ctx() -> Arc<AppCtx> {
        crate::chat_test_support::build_test_context()
    }
}

#[cfg(test)]
mod poisoned_lock_tests {
    use super::*;

    #[tokio::test]
    async fn tunnel_url_write_survives_a_poisoned_lock() {
        let ctx = AppCtx::test_ctx();
        std::thread::scope(|scope| {
            assert!(
                scope
                    .spawn(|| {
                        let _guard = ctx.infra.tunnel_url.write().unwrap();
                        panic!("poison tunnel URL");
                    })
                    .join()
                    .is_err()
            );
        });

        ctx.set_tunnel_url(Some("https://example.test".to_string()));
        assert_eq!(ctx.tunnel_url().as_deref(), Some("https://example.test"));
    }
}
