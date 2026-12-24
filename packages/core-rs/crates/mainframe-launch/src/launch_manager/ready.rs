use super::*;
use crate::tunnel_error::TunnelStartError;

/// The longest wait before a dead preview tunnel is replaced. A tunnel that
/// lasted this long starts the waits over.
const MAX_TUNNEL_RETRY: Duration = Duration::from_secs(60);

/// The container engine holds the published ports, so a start on a port in
/// use attaches to the containers that are already up.
const CONTAINER_TOOLS: [&str; 4] = ["docker", "docker-compose", "podman", "podman-compose"];

fn runs_containers(config: &LaunchConfiguration) -> bool {
    std::path::Path::new(&config.runtime_executable)
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| CONTAINER_TOOLS.contains(&name))
}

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

fn is_running(status: &Mutex<LaunchProcessStatus>) -> bool {
    *status.lock_recover() == LaunchProcessStatus::Running
}

async fn port_accepts(port: u16) -> bool {
    let connect = tokio::net::TcpStream::connect(("localhost", port));
    matches!(
        tokio::time::timeout(Duration::from_secs(3), connect).await,
        Ok(Ok(_))
    )
}

impl LaunchManager {
    /// Refuse a start on a port another server holds. A server we just stopped
    /// can leave its port in use for a moment, so its next start waits for it.
    pub(super) async fn port_free(&self, config: &LaunchConfiguration) -> Result<(), LaunchError> {
        let Some(port) = tcp_port(config).filter(|_| !runs_containers(config)) else {
            return Ok(());
        };
        let inner = &self.inner;
        let name = &config.name;
        let stopped = *inner.stop_lock(name).lock().await;
        while !inner.processes.contains_key(name) && port_accepts(port).await {
            if stopped.is_none_or(|at| at.elapsed() >= inner.timings.port_release) {
                tracing::warn!(
                    name,
                    port,
                    "launch port is already in use, refusing the start"
                );
                return Err(LaunchError::PortInUse {
                    name: name.clone(),
                    port,
                });
            }
            sleep(inner.timings.port_poll).await;
        }
        Ok(())
    }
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

    /// Keep a preview tunnel open for as long as the run lasts, replacing one
    /// whose cloudflared dies after a wait that doubles until one lasts. A
    /// start that fails is reported and not retried.
    pub(super) fn start_preview(
        self: &Arc<Self>,
        name: &str,
        port: u16,
        status: Arc<Mutex<LaunchProcessStatus>>,
    ) {
        let Some(tunnel) = self.tunnel_manager.clone() else {
            return;
        };
        let inner = self.clone();
        let name = name.to_string();
        tokio::spawn(async move {
            let label = preview_tunnel_label(&inner.project_id, &inner.project_path, &name);
            let mut retry = inner.timings.tunnel_retry;
            loop {
                let started = tunnel.start(port, &label, None).await;
                let opened = started.is_ok();
                let published = inner.publish_preview(&name, started, &status);
                if !opened {
                    return;
                }
                if !published {
                    tunnel.stop(&label).await;
                    return;
                }
                let opened_at = Instant::now();
                tunnel.closed(&label).await;
                if !is_running(&status) {
                    return;
                }
                if opened_at.elapsed() >= MAX_TUNNEL_RETRY {
                    retry = inner.timings.tunnel_retry;
                }
                tracing::warn!(name, wait = ?retry, "preview tunnel died, opening a new one");
                sleep(retry).await;
                retry = (retry * 2).min(MAX_TUNNEL_RETRY);
                if !is_running(&status) {
                    return;
                }
            }
        });
    }

    /// Publish how the start of `name`'s preview tunnel ended. `false`, with
    /// nothing published, once its process stopped or failed: clients have
    /// dropped that run's tunnel by then.
    fn publish_preview(
        &self,
        name: &str,
        started: Result<String, TunnelStartError>,
        status: &Mutex<LaunchProcessStatus>,
    ) -> bool {
        let status = status.lock_recover();
        if *status != LaunchProcessStatus::Running {
            return false;
        }
        let event = match started {
            Ok(url) => DaemonEvent::LaunchTunnel {
                project_id: self.project_id.clone(),
                effective_path: self.project_path.clone(),
                name: name.to_string(),
                url,
            },
            Err(error) => {
                tracing::warn!(name, error = %error, "tunnel failed to start");
                DaemonEvent::LaunchTunnelFailed {
                    project_id: self.project_id.clone(),
                    effective_path: self.project_path.clone(),
                    name: name.to_string(),
                    error: error.to_string(),
                }
            }
        };
        (self.on_event)(event);
        true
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
