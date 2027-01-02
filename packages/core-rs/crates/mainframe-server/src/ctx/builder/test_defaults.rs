use super::*;
use crate::orchestration_deps::OrchestrationParts;
use crate::provider_setup::ProviderSetup;
use crate::{RegistryLaunchStopper, RegistryScopeTunnelStopper, build_orchestration};
use mainframe_services::quota::{QuotaManager, QuotaManagerDeps};

impl AppCtxBuilder {
    pub(super) fn assemble_test(mut self) -> AppCtx {
        let core = self.core_defaults();
        let infra = self.infra_defaults(&core);
        let (services, quota) = self.service_defaults(&core);
        let chat = self.chat_defaults(&core, &infra, &services, quota);
        AppCtx {
            core,
            infra,
            services,
            chat,
        }
    }

    fn core_defaults(&mut self) -> CoreCtx {
        CoreCtx {
            db: self.db.clone(),
            own_files: self.own_files.clone(),
            data_dir: self.data_dir.clone(),
            broadcast: self
                .broadcast
                .take()
                .unwrap_or_else(|| broadcast::channel(1024).0),
            resolved_path: self
                .resolved_path
                .take()
                .unwrap_or_else(|| ResolvedPath::from_value("/usr/bin:/bin")),
            git: self.git.take().unwrap_or_default(),
            adapter_registry: self
                .adapter_registry
                .take()
                .unwrap_or_else(|| Arc::new(AdapterRegistry::new())),
            background_tasks: self
                .background_tasks
                .take()
                .unwrap_or_else(|| Arc::new(BackgroundTaskTracker::new())),
            claude_workflows: self
                .claude_workflows
                .take()
                .unwrap_or_else(|| Arc::new(ClaudeWorkflowStore::new())),
            version: self.version.take().unwrap_or_else(|| "0.0.0-test".into()),
            port: self.port.unwrap_or(0),
            auth_secret: self.auth_secret.take().flatten(),
            strict_auth: self.strict_auth,
            page_origins: std::mem::take(&mut self.page_origins),
            gateway_key: self.gateway_key.take(),
            personal_worker: self.personal_worker.unwrap_or(true),
        }
    }

    fn service_defaults(&mut self, core: &CoreCtx) -> (ServicesCtx, Arc<QuotaManager>) {
        let services = self.services.take().unwrap_or_else(|| {
            let tx = core.broadcast.clone();
            Services {
                attachments: Arc::new(AttachmentStore::new(core.data_dir.join("attachments"))),
                push: Arc::new(PushService::new()),
                watcher: Arc::new(FileWatcherService::new(move |event| {
                    let _ = tx.send(event);
                })),
            }
        });
        let credentials = self.credentials.take();
        let cli_updates = crate::cli_update::CliUpdateManager::for_daemon(core);
        let voice = assemble::voice_over(self.voice.take(), credentials.as_ref());
        let tx = core.broadcast.clone();
        let manager = Arc::new(QuotaManager::new(QuotaManagerDeps {
            settings: Arc::new(core.db.clone()),
            now: None,
            emit_event: Box::new(move |event| {
                let _ = tx.send(event);
            }),
        }));
        (
            ServicesCtx {
                attachments: services.attachments,
                push: services.push,
                watcher: services.watcher,
                quota: self.quota.take().unwrap_or_else(|| manager.clone()),
                provider_setup: ProviderSetup::for_daemon(core, cli_updates.clone()),
                cli_updates,
                automations: self.automations.take().flatten(),
                credentials,
                voice,
            },
            manager,
        )
    }

    fn infra_defaults(&mut self, core: &CoreCtx) -> InfraCtx {
        let tx = core.broadcast.clone();
        let on_event: mainframe_launch::BroadcastFn = Arc::new(move |event| {
            let _ = tx.send(event);
        });
        let tunnel_manager = self
            .tunnel_manager
            .take()
            .unwrap_or_else(|| Arc::new(TunnelManager::new(Some(on_event.clone()))));
        let port_tunnels = self
            .port_tunnels
            .take()
            .unwrap_or_else(|| Arc::new(PortTunnelRegistry::new(tunnel_manager.clone())));
        let launch_registry = self.launch_registry.take().unwrap_or_else(|| {
            Arc::new(LaunchRegistry::new(on_event, Some(tunnel_manager.clone())))
        });
        let plugin_manager = self.plugin_manager.take().unwrap_or_else(|| {
            let tx = core.broadcast.clone();
            Arc::new(PluginManager::new(
                mainframe_plugins::manager::PluginManagerDeps {
                    host_db: Arc::new(crate::wiring::plugin_host_db::DaemonPluginHostDb::new(
                        core.db.clone(),
                        core.adapter_registry.clone(),
                    )),
                    emit: Arc::new(move |event| {
                        let _ = tx.send(event);
                    }),
                    github: None,
                },
            ))
        });
        InfraCtx {
            tunnel_boot: Default::default(),
            tunnel_switch: Default::default(),
            pairing_tunnel: Default::default(),
            tunnel_manager,
            port_tunnels,
            launch_registry,
            plugin_manager,
            lsp_manager: self
                .lsp_manager
                .take()
                .unwrap_or_else(|| Arc::new(LspManager::new(mainframe_lsp::LspRegistry::new()))),
            ws_clients: self
                .ws_clients
                .take()
                .unwrap_or_else(|| Arc::new(dashmap::DashMap::new())),
            removed_devices: broadcast::channel(16).0,
            tunnel_url: self.tunnel_url.take().unwrap_or_default(),
        }
    }

    fn chat_defaults(
        &mut self,
        core: &CoreCtx,
        infra: &InfraCtx,
        services: &ServicesCtx,
        quota: Arc<QuotaManager>,
    ) -> ChatCtx {
        let facade_hub = self.facade_hub.take().unwrap_or_default();
        let chat_manager = self.chat_manager.take().unwrap_or_else(|| {
            crate::chat_deps::build_with_codex_owner(
                crate::ChatManagerParams {
                    db: core.db.clone(),
                    adapters: core.adapter_registry.clone(),
                    background_tasks: core.background_tasks.clone(),
                    attachments: services.attachments.clone(),
                    push: services.push.clone(),
                    git: core.git,
                    broadcast: core.broadcast.clone(),
                    launch: Arc::new(RegistryLaunchStopper::new(infra.launch_registry.clone())),
                    scope_tunnels: Arc::new(RegistryScopeTunnelStopper::new(
                        infra.port_tunnels.clone(),
                        core.db.clone(),
                    )),
                    quota,
                    claude_workflows: core.claude_workflows.clone(),
                    chat_surface: Some(facade_hub.as_chat_surface()),
                    data_dir: core.data_dir.clone(),
                },
                Some(core.data_dir.join("codex-owner")),
                None,
            )
        });
        let orchestration = self.orchestration.take().unwrap_or_else(|| {
            build_orchestration(
                chat_manager.clone(),
                core.db.clone(),
                core.adapter_registry.clone(),
                core.broadcast.clone(),
                OrchestrationParts {
                    version: &core.version,
                    daemon_port: core.port,
                    own_files: core.own_files.clone(),
                    attachments: services.attachments.clone(),
                    resolved_path: core.resolved_path.clone(),
                    credentials: services.credentials.clone(),
                },
            )
        });
        let heartbeat_interval_ms = self
            .facade_heartbeat_interval_ms
            .unwrap_or(mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS);
        ChatCtx::new(
            chat_manager,
            facade_hub,
            orchestration,
            heartbeat_interval_ms,
        )
    }
}
