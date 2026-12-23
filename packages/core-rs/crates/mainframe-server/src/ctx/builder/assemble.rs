use super::*;

#[derive(Debug, thiserror::Error)]
#[error("missing application context dependency: {0}")]
pub struct BuildError(&'static str);

macro_rules! required {
    ($builder:ident, $field:ident) => {
        $builder.$field.ok_or(BuildError(stringify!($field)))?
    };
}

impl AppCtxBuilder {
    fn is_personal_worker(&self) -> bool {
        self.personal_worker
            .unwrap_or_else(crate::worker_role::personal_worker_from_env)
    }

    pub(super) fn assemble(self) -> Result<AppCtx, BuildError> {
        #[cfg(any(test, feature = "test-support"))]
        if self.test_defaults {
            return Ok(self.assemble_test());
        }
        let personal_worker = self.is_personal_worker();
        let services = required!(self, services);
        let core = CoreCtx {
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
            personal_worker,
        };
        let cli_updates = crate::cli_update::CliUpdateManager::for_daemon(&core);
        Ok(AppCtx {
            core,
            infra: InfraCtx {
                tunnel_boot: Default::default(),
                tunnel_manager: required!(self, tunnel_manager),
                port_tunnels: required!(self, port_tunnels),
                launch_registry: required!(self, launch_registry),
                plugin_manager: required!(self, plugin_manager),
                lsp_manager: required!(self, lsp_manager),
                ws_clients: required!(self, ws_clients),
                tunnel_url: required!(self, tunnel_url),
            },
            services: ServicesCtx {
                attachments: services.attachments,
                push: services.push,
                watcher: services.watcher,
                quota: required!(self, quota),
                cli_updates,
                voice: self.voice.unwrap_or_default(),
                automations: required!(self, automations),
            },
            chat: ChatCtx::new(
                required!(self, chat_manager),
                required!(self, facade_hub),
                required!(self, orchestration),
                required!(self, facade_heartbeat_interval_ms),
            ),
        })
    }
}
