use super::*;

pub(super) struct Resources {
    pub(super) broadcast: broadcast::Sender<DaemonEvent>,
    pub(super) _keepalive_rx: broadcast::Receiver<DaemonEvent>,
    pub(super) child_registry: Arc<dyn ChildRegistryPort>,
    pub(super) tunnel_manager: Arc<TunnelManager>,
    pub(super) port_tunnels: Arc<PortTunnelRegistry>,
    pub(super) launch_registry: Arc<LaunchRegistry>,
    pub(super) background_tasks: Arc<BackgroundTaskTracker>,
    pub(super) claude_workflows: Arc<ClaudeWorkflowStore>,
    pub(super) adapters: Arc<AdapterRegistry>,
    pub(super) services: Services,
}
impl Resources {
    pub(super) async fn new(bound: &BoundBootstrap) -> Self {
        let data_dir = &bound.input.paths.data_dir;
        let resolved_path = &bound.input.resolved_path;
        let (broadcast, _keepalive_rx) = tokio::sync::broadcast::channel::<DaemonEvent>(1024);

        let watcher_tx = broadcast.clone();
        let watcher = FileWatcherService::new(move |event| {
            let _ = watcher_tx.send(event);
        });

        let event_bcast = broadcast.clone();
        let on_event: BroadcastFn = Arc::new(move |event| {
            let _ = event_bcast.send(event);
        });

        let child_registry: Arc<dyn ChildRegistryPort> = Arc::new(FileChildRegistry::new(
            data_dir
                .join("managed-children.json")
                .to_string_lossy()
                .into_owned(),
        ));

        let (tunnel_manager, port_tunnels, launch_registry) =
            launch_handles(bound, &on_event, &child_registry);
        let background_tasks =
            Arc::new(BackgroundTaskTracker::new().with_resolved_path(resolved_path.clone()));
        let claude_workflows = Arc::new(ClaudeWorkflowStore::new());
        let adapters = adapters(
            bound,
            &background_tasks,
            &claude_workflows,
            &tunnel_manager,
            &broadcast,
        );
        let services = Services {
            attachments: Arc::new(AttachmentStore::new(data_dir.join("attachments"))),
            push: Arc::new(push_service(&bound.db, PushService::new()).await),
            watcher: Arc::new(watcher),
        };

        Self {
            broadcast,
            _keepalive_rx,
            child_registry,
            tunnel_manager,
            port_tunnels,
            launch_registry,
            background_tasks,
            claude_workflows,
            adapters,
            services,
        }
    }
}

/// The push service with the tokens paired phones registered before the last
/// exit. A token Expo stops accepting is cleared from its device row too.
async fn push_service(db: &Db, push: PushService) -> PushService {
    let forget = db.clone();
    let push = push.with_dropped_handler(Box::new(move |device_id, token| {
        let db = forget.clone();
        tokio::spawn(async move {
            let cleared = db
                .call(move |db| db.devices.clear_push_token(&device_id, Some(&token)))
                .await;
            if let Err(err) = cleared {
                tracing::warn!(error = %err, "could not clear a rejected push token");
            }
        });
    }));
    let worker_id = db.call(|db| db.project_bots.consult_origin()).await;
    let push = push.with_worker_id(
        worker_id
            .inspect_err(|err| tracing::warn!(error = %err, "pushes will not name this worker"))
            .ok(),
    );
    match db
        .call(|db| {
            db.devices
                .push_tokens()?
                .into_iter()
                .map(|(id, token)| {
                    let enabled = db.devices.request_previews(&id, None)?.unwrap_or(false);
                    Ok((id, token, enabled))
                })
                .collect::<Result<Vec<_>, _>>()
        })
        .await
    {
        Ok(tokens) => {
            for (device_id, push_token, enabled) in tokens {
                push.set_previews(&device_id, enabled);
                push.register_device(&device_id, &push_token);
            }
        }
        Err(err) => tracing::warn!(error = %err, "could not load saved push tokens"),
    }
    push
}

fn launch_handles(
    bound: &BoundBootstrap,
    on_event: &BroadcastFn,
    child_registry: &Arc<dyn ChildRegistryPort>,
) -> (
    Arc<TunnelManager>,
    Arc<PortTunnelRegistry>,
    Arc<LaunchRegistry>,
) {
    let resolved_path = &bound.input.resolved_path;
    let tunnel_manager = Arc::new(
        TunnelManager::new(Some(Arc::clone(on_event)))
            .with_registry(Arc::clone(child_registry))
            .with_resolved_path(resolved_path.as_str()),
    );
    let port_tunnels = Arc::new(PortTunnelRegistry::new(Arc::clone(&tunnel_manager)));
    let launch_registry = Arc::new(
        LaunchRegistry::new(Arc::clone(on_event), Some(Arc::clone(&tunnel_manager)))
            .with_child_registry(Arc::clone(child_registry))
            .with_resolved_path(resolved_path.as_str()),
    );

    (tunnel_manager, port_tunnels, launch_registry)
}

fn adapters(
    bound: &BoundBootstrap,
    background_tasks: &Arc<BackgroundTaskTracker>,
    claude_workflows: &Arc<ClaudeWorkflowStore>,
    tunnel_manager: &Arc<TunnelManager>,
    broadcast: &broadcast::Sender<DaemonEvent>,
) -> Arc<AdapterRegistry> {
    let resolved_path = &bound.input.resolved_path;
    let db = &bound.db;
    let adapters = Arc::new(AdapterRegistry::new());
    adapters.register(Arc::new(
        ClaudeAdapter::new(
            Arc::clone(background_tasks),
            Arc::clone(claude_workflows),
            resolved_path.clone(),
        )
        .with_history_cache_dir(bound.input.paths.data_dir.join("cache/history-sources")),
    ));
    adapters.register(Arc::new(
        CodexAdapter::new(Arc::clone(background_tasks), resolved_path.clone())
            .with_settings(Arc::new(db.clone())),
    ));
    if std::env::var("E2E_MODE").as_deref() == Ok("mock") {
        tracing::warn!("E2E mock mode enabled; registering the native replay adapters");
        for mock in e2e_mock::mock_adapters(background_tasks, claude_workflows, |name| {
            std::env::var(name).ok()
        }) {
            adapters.register(Arc::new(mock));
        }
    }
    adapters.register(Arc::new(mainframe_adapter_acp::google(
        resolved_path.clone(),
    )));
    adapters.register(Arc::new(mainframe_adapter_acp::grok(resolved_path.clone())));
    adapters.seed_static_snapshots();

    spawn_task_event_bridge(Arc::clone(background_tasks), broadcast.clone());
    spawn_workflow_run_bridge(claude_workflows, broadcast.clone());

    // Kill adapters and cloudflared before the default panic hook to avoid orphaning them.
    install_panic_cleanup(&adapters, tunnel_manager);
    // Configure before serve so no request can trigger an unconfigured probe.
    adapters.configure_refresh(Arc::new(DaemonRefreshDeps {
        db: db.clone(),
        broadcast: broadcast.clone(),
        resolved_path: resolved_path.clone(),
    }));

    adapters
}

fn install_panic_cleanup(adapters: &Arc<AdapterRegistry>, tunnel_manager: &Arc<TunnelManager>) {
    {
        let panic_adapters = Arc::clone(adapters);
        let panic_tunnel = Arc::clone(tunnel_manager);
        let default_hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            tracing::error!(panic = %info, "Uncaught exception");
            // Launch teardown needs async I/O; the next boot sweep handles those children.
            panic_adapters.kill_all();
            panic_tunnel.signal_all_on_panic();
            default_hook(info);
        }));
    }
}

#[cfg(test)]
#[path = "resources_tests.rs"]
mod tests;
