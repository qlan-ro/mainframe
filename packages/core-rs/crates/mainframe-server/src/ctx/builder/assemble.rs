use super::*;
use crate::credentials::CredentialService;
use crate::provider_setup::ProviderSetup;
use crate::voice::{VoiceConfig, VoiceService};
use crate::worker_role::personal_worker_from_env as from_env;
use mainframe_launch::command_env;

#[derive(Debug, thiserror::Error)]
#[error("missing application context dependency: {0}")]
pub struct BuildError(&'static str);

macro_rules! required {
    ($builder:ident, $field:ident) => {
        $builder.$field.ok_or(BuildError(stringify!($field)))?
    };
}

/// The given voice service, or one that reads its key from `credentials`.
pub(super) fn voice_over(
    given: Option<Arc<VoiceService>>,
    credentials: Option<&Arc<CredentialService>>,
) -> Arc<VoiceService> {
    let stored = || VoiceService::new(VoiceConfig::default(), credentials.cloned());
    given.unwrap_or_else(|| Arc::new(stored()))
}

fn services_ctx(
    core: &CoreCtx,
    services: Services,
    quota: Arc<dyn QuotaService>,
    automations: Option<Arc<AutomationsEngine>>,
    voice: Arc<VoiceService>,
    credentials: Arc<CredentialService>,
) -> ServicesCtx {
    let cli_updates = crate::cli_update::CliUpdateManager::for_daemon(core);
    ServicesCtx {
        attachments: services.attachments,
        push: services.push,
        watcher: services.watcher,
        quota,
        provider_setup: ProviderSetup::for_daemon(core, cli_updates.clone()),
        cli_updates,
        automations,
        voice,
        credentials: Some(credentials),
    }
}

fn with_command_env(chats: Arc<ChatManager>, core: &CoreCtx) -> Arc<ChatManager> {
    (chats.worktree_setups()).run_with(command_env(&core.resolved_path));
    chats
}

impl AppCtxBuilder {
    pub(super) fn assemble(self) -> Result<AppCtx, BuildError> {
        let services = required!(self, services);
        let core = CoreCtx {
            own_files: self.own_files,
            db: self.db,
            data_dir: self.data_dir,
            git: required!(self, git),
            broadcast: required!(self, broadcast),
            resolved_path: required!(self, resolved_path),
            adapter_registry: required!(self, adapter_registry),
            background_tasks: required!(self, background_tasks),
            claude_workflows: required!(self, claude_workflows),
            version: required!(self, version),
            port: required!(self, port),
            auth_secret: required!(self, auth_secret),
            strict_auth: self.strict_auth,
            page_origins: self.page_origins,
            gateway_key: self.gateway_key,
            personal_worker: self.personal_worker.unwrap_or_else(from_env),
        };
        let credentials = required!(self, credentials);
        let chat_manager = with_command_env(required!(self, chat_manager), &core);
        Ok(AppCtx {
            services: services_ctx(
                &core,
                services,
                required!(self, quota),
                required!(self, automations),
                voice_over(self.voice, Some(&credentials)),
                credentials,
            ),
            core,
            infra: InfraCtx {
                tunnel_boot: Default::default(),
                tunnel_switch: Default::default(),
                pairing_tunnel: Default::default(),
                tunnel_manager: required!(self, tunnel_manager),
                port_tunnels: required!(self, port_tunnels),
                launch_registry: required!(self, launch_registry),
                plugin_manager: required!(self, plugin_manager),
                lsp_manager: required!(self, lsp_manager),
                ws_clients: required!(self, ws_clients),
                removed_devices: broadcast::channel(16).0,
                tunnel_url: required!(self, tunnel_url),
            },
            chat: ChatCtx::new(
                chat_manager,
                required!(self, facade_hub),
                required!(self, orchestration),
                required!(self, facade_heartbeat_interval_ms),
            ),
        })
    }
}
