use super::*;

/// The config's port as a TCP port. `parse_launch_config` only admits
/// 1–65535, so `None` here means no port was configured.
pub(super) fn tcp_port(config: &LaunchConfiguration) -> Option<u16> {
    let port = config.port?;
    let tcp = u16::try_from(port).ok();
    if tcp.is_none() {
        tracing::warn!(name = %config.name, port, "launch port is out of range; ignoring it");
    }
    tcp
}

pub(super) async fn port_accepts(port: u16) -> bool {
    let connect = tokio::net::TcpStream::connect(("localhost", port));
    matches!(
        tokio::time::timeout(Duration::from_secs(3), connect).await,
        Ok(Ok(_))
    )
}

/// Poll `localhost:port` until it accepts a TCP connection or the process
/// exits/stops. Returns `true` if it timed out. Readiness is a TCP connect, not
/// an HTTP probe.
async fn wait_for_port(
    port: u16,
    status: &Arc<Mutex<LaunchProcessStatus>>,
    timings: &LaunchTimings,
) -> bool {
    let start = Instant::now();
    loop {
        {
            let current = *status.lock_recover();
            if current == LaunchProcessStatus::Stopped || current == LaunchProcessStatus::Failed {
                return false;
            }
        }
        if start.elapsed() > timings.port_timeout {
            tracing::warn!(port, "port readiness timeout, proceeding anyway");
            return true;
        }
        if port_accepts(port).await {
            return false;
        }
        sleep(timings.port_poll).await;
    }
}

impl Inner {
    /// Wait for the port, then mark a still-starting process `running`.
    /// Returns whether the process is running, i.e. was not stopped and did
    /// not fail meanwhile.
    pub(super) async fn ready(
        &self,
        name: &str,
        port: Option<u16>,
        status: &Arc<Mutex<LaunchProcessStatus>>,
    ) -> bool {
        if let Some(port) = port {
            tracing::info!(name, port, "waiting for port to become ready…");
            if wait_for_port(port, status, &self.timings).await {
                (self.on_event)(DaemonEvent::LaunchPortTimeout {
                    project_id: self.project_id.clone(),
                    effective_path: self.project_path.clone(),
                    name: name.to_string(),
                    port: i64::from(port),
                });
            }
        }
        let mut guard = status.lock_recover();
        if *guard == LaunchProcessStatus::Starting {
            *guard = LaunchProcessStatus::Running;
            self.state.set_status(name, LaunchProcessStatus::Running);
            self.emit_status(name, LaunchProcessStatus::Running);
            tracing::info!(name, ?port, "launch process ready");
        }
        *guard == LaunchProcessStatus::Running
    }

    pub(super) fn start_preview(self: &Arc<Self>, name: &str, port: u16) {
        let Some(tunnel) = self.tunnel_manager.clone() else {
            return;
        };
        let inner = self.clone();
        let name = name.to_string();
        tokio::spawn(async move {
            let label = preview_tunnel_label(&inner.project_id, &inner.project_path, &name);
            let event = match tunnel.start(port, &label, None).await {
                Ok(url) => DaemonEvent::LaunchTunnel {
                    project_id: inner.project_id.clone(),
                    effective_path: inner.project_path.clone(),
                    name,
                    url,
                },
                Err(error) => {
                    tracing::warn!(name, error = %error, "tunnel failed to start");
                    DaemonEvent::LaunchTunnelFailed {
                        project_id: inner.project_id.clone(),
                        effective_path: inner.project_path.clone(),
                        name,
                        error: error.to_string(),
                    }
                }
            };
            (inner.on_event)(event);
        });
    }

    pub(super) async fn stop_preview(&self, name: &str) {
        if let Some(tunnel) = &self.tunnel_manager {
            tunnel
                .stop(&preview_tunnel_label(
                    &self.project_id,
                    &self.project_path,
                    name,
                ))
                .await;
        }
    }
}

/// The `TunnelManager` label of a Run preview. A config name alone is not
/// unique: two projects, or two worktrees of one project, can each run a config
/// named `web`, and a shared label would let one start or stop kill the other's
/// tunnel. The scope is JSON-encoded so no project id, path or name can make two
/// scopes collide.
pub fn preview_tunnel_label(project_id: &str, effective_path: &str, name: &str) -> String {
    let scope = serde_json::json!([project_id, effective_path, name]);
    format!("preview:{scope}")
}
