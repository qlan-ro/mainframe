use super::*;

/// How long shutdown waits for history caches still stale from a recent turn.
/// The desktop shell allows the daemon 10 s to stop; the flush and the agents' stop
/// after it (5 s at worst) run beside the LSP stop (about 9 s at worst), so they add
/// to the total only if they outlast it.
const HISTORY_FLUSH_BUDGET: std::time::Duration = std::time::Duration::from_secs(2);

/// How long shutdown waits for OpenAI to confirm the end of a Live call, beside the LSP stop.
const VOICE_END_BUDGET: std::time::Duration = std::time::Duration::from_secs(5);

pub struct ReadyDaemon {
    daemon: Daemon,
    liveness: mainframe_background_tasks::liveness::LivenessSchedulerHandle,
    _quota_scheduler: QuotaPullScheduler,
}

impl Daemon {
    pub async fn post_bind(self) -> ReadyDaemon {
        info!(addr = %format!("127.0.0.1:{}", self.ctx.core.port), version = %self.ctx.core.version, "mainframe-daemon listening");
        // Bind is the single-instance guard; sweep before spawning our tunnel.
        let sweep =
            sweep_stray_children(self.handles.child_registry.as_ref(), &default_sweep_deps()).await;
        if sweep.reaped > 0 || sweep.skipped > 0 {
            info!(
                total = sweep.total,
                reaped = sweep.reaped,
                skipped = sweep.skipped,
                "stray child process sweep complete"
            );
        }
        let liveness = start_liveness_scheduler(self.ctx.core.background_tasks.clone());
        spawn_reconcile(
            self.ctx.core.db.clone(),
            self.ctx.core.background_tasks.clone(),
        );
        self.spawn_recent_tail_prewarm();
        self.ctx.chat.orchestration.reconcile_boot().await;
        spawn_worktree_backfill(self.ctx.core.db.clone());
        crate::routes::session_moves::watch_kept(&self.ctx);
        self.start_catalog_refresh();
        if std::env::var_os("E2E_MODE").is_none() {
            tokio::spawn(self.ctx.services.cli_updates.clone().run_periodic_checks());
        }
        let port_tunnels = self.ctx.infra.port_tunnels.clone();
        tokio::spawn(async move { port_tunnels.run_idle_checks().await });
        let quota_scheduler = self.start_quota_scheduler();
        ReadyDaemon {
            daemon: self,
            liveness,
            _quota_scheduler: quota_scheduler,
        }
    }

    fn spawn_recent_tail_prewarm(&self) {
        let manager = self.ctx.chat.chat_manager.clone();
        let hub = self.ctx.chat.facade_hub.clone();
        let db = self.ctx.core.db.clone();
        tokio::spawn(async move {
            let Ok(chats) = db.call(|db| db.chats.recent(1, true, &[])).await else {
                return;
            };
            let newest = chats
                .into_iter()
                .filter(|c| c.status != mainframe_types::chat::ChatStatus::Archived)
                .max_by(|a, b| a.updated_at.cmp(&b.updated_at));
            if let Some(chat) = newest
                && hub.prewarm_tail(&manager, &chat.id).await
            {
                tracing::debug!(chat_id = %chat.id, "prewarmed recent transcript tail");
            }
        });
    }

    fn start_catalog_refresh(&self) {
        let adapters = self.ctx.core.adapter_registry.clone();
        if std::env::var_os("E2E_MODE").is_some() {
            adapters.allow_refresh_for(
                adapters
                    .get_all()
                    .iter()
                    .filter(|adapter| adapter.id().starts_with("mock-cli"))
                    .map(|adapter| adapter.id().to_string()),
            );
        } else {
            adapters.allow_refresh();
        }
        tokio::spawn(async move {
            adapters.refresh_all().await;
        });
    }

    fn start_quota_scheduler(&self) -> QuotaPullScheduler {
        let sources: Vec<_> = crate::wiring::quota::quota_sources(&self.ctx.core.adapter_registry)
            .into_iter()
            .map(|source| (source.id, source.poll))
            .collect();
        let periodic: Vec<_> = sources
            .iter()
            .filter(|(_, poll)| *poll)
            .map(|(id, _)| id.clone())
            .collect();
        let quota = self.handles.quota_manager.clone();
        let clients = self.ctx.infra.ws_clients.clone();
        let mut scheduler = QuotaPullScheduler::new(QuotaPullSchedulerDeps {
            refresh: Arc::new(move || {
                let quota = quota.clone();
                let periodic = periodic.clone();
                Box::pin(async move {
                    for id in periodic {
                        quota.refresh(&id).await;
                    }
                })
            }),
            has_clients: Arc::new(move || !clients.is_empty()),
            interval_ms: None,
        });
        scheduler.start();
        let quota = self.handles.quota_manager.clone();
        tokio::spawn(async move {
            for (id, poll) in sources {
                if !poll {
                    quota.refresh(&id).await;
                }
            }
        });
        scheduler
    }

    async fn start_tunnel(ctx: &AppCtx, config: &MainframeConfig) {
        let _boot = ctx.infra.tunnel_boot.write().await;
        if config.tunnel == Some(true) {
            let options = config.tunnel_token.clone().map(|token| TunnelStartOptions {
                token: Some(token),
                url: config.tunnel_url.clone(),
                ..TunnelStartOptions::default()
            });
            match ctx
                .infra
                .tunnel_manager
                .start(ctx.core.port, "daemon", options)
                .await
            {
                Ok(url) => {
                    ctx.set_tunnel_url(Some(url.clone()));
                    info!(tunnel_url = %url, "Daemon tunnel started");
                    tracing::warn!(
                        "Daemon is publicly accessible via tunnel — do not share this URL in untrusted environments"
                    );
                }
                Err(error) => {
                    tracing::error!(%error, "Failed to start daemon tunnel — continuing without tunnel")
                }
            }
        } else if let Some(url) = config.tunnel_url.clone() {
            ctx.set_tunnel_url(Some(url.clone()));
            info!(tunnel_url = %url, "Using configured tunnel URL (no auto-start)");
        }
    }

    pub async fn serve(self, signal: impl Future<Output = ()>) -> std::io::Result<()> {
        self.post_bind().await.serve(signal).await
    }

    async fn shutdown(ctx: Arc<AppCtx>, handles: DaemonHandles) {
        info!("Shutting down...");
        handles.orchestration_events.abort();
        ctx.stop_work().await;
        drop(handles.keepalive);
    }
}

impl AppCtx {
    /// Ends everything the daemon runs or pays for.
    pub async fn stop_work(&self) {
        if let Some(automations) = &self.services.automations {
            automations.stop();
        }
        self.chat.orchestration.credentials().revoke_all();
        // The LSP stop (its grace periods run concurrently, about 9 s at worst)
        // is the long pole, so the history flush and everything else run
        // beside it instead of ahead of it. The flush must finish before the
        // chat manager shuts down and the agents are stopped.
        tokio::join!(
            self.infra.lsp_manager.shutdown_all(),
            self.end_voice(),
            async {
                self.chat
                    .facade_hub
                    .flush_history_refreshes(HISTORY_FLUSH_BUDGET)
                    .await;
                self.chat.chat_manager.shut_down();
                self.infra.plugin_manager.unload_all();
                tokio::join!(
                    self.core.adapter_registry.stop_sessions(),
                    shutdown_launches_and_tunnels(
                        &self.infra.launch_registry,
                        &self.infra.tunnel_manager,
                    ),
                );
            }
        );
    }

    async fn end_voice(&self) {
        let ending = self.services.voice.end_sessions();
        if tokio::time::timeout(VOICE_END_BUDGET, ending)
            .await
            .is_err()
        {
            tracing::warn!("voice sessions may still be open at the provider");
        }
    }
}

impl ReadyDaemon {
    pub async fn serve(self, signal: impl Future<Output = ()>) -> std::io::Result<()> {
        let daemon = self.daemon;
        spawn_broadcast_pump(daemon.ctx.clone());
        let app = build_app(daemon.ctx.clone());
        info!(port = daemon.ctx.core.port, "Daemon ready");
        let ctx = daemon.ctx.clone();
        let server = crate::wiring::shutdown::serve(daemon.listeners, app, signal, async {
            Daemon::shutdown(daemon.ctx, daemon.handles).await;
            self.liveness.stop();
        });
        tokio::pin!(server);
        // Claim the tunnel before accepting control requests, without delaying local chat reads.
        tokio::select! {
            biased;
            () = Daemon::start_tunnel(&ctx, &daemon.config) => server.await,
            result = &mut server => result,
        }
    }
}
