//! What a test can choose about the server it spawns.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use mainframe_server::Db;
use mainframe_server::credentials::CredentialService;
use mainframe_server::ctx::{AppCtx, AppCtxBuilder};
use mainframe_server::shared_bot::SharedBotConfig;
use mainframe_server::voice::VoiceService;
use mainframe_types::events::DaemonEvent;

use super::tunnel_stub;

/// Which stand-in `cloudflared` a tunnel-enabled harness spawns.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum TunnelStub {
    /// Prints a distinct URL per invocation and appends to `spawns.log`, so tests
    /// can count spawns and tell a reused tunnel from a respawned one.
    Counting,
    /// Never prints a URL, so the tunnel stays mid-start.
    Silent,
}

/// The voice service and the store its key is in; the defaults without one.
#[derive(Default)]
pub struct VoiceServices(pub Option<(Arc<VoiceService>, Arc<CredentialService>)>);

impl VoiceServices {
    pub(super) fn test_builder(self, db: Db, data_dir: &Path) -> AppCtxBuilder {
        let builder = AppCtx::test_builder(db, data_dir.to_path_buf());
        match self.0 {
            Some((voice, credentials)) => builder.voice(voice).credentials(credentials),
            None => builder,
        }
    }
}

pub struct TestServerOptions {
    pub auth_secret: Option<String>,
    /// `Some` wires a `PortTunnelRegistry` over a `TunnelManager` driving the stub.
    pub tunnel: Option<TunnelStub>,
    /// `AppCtx::port`. The tunnel routes gate on it being non-zero and report it
    /// as `daemonPort`.
    pub port: u16,
    /// `AppCtx::facade_heartbeat_interval_ms`. Defaults to the production
    /// cadence; facade heartbeat tests shrink this so they observe multiple
    /// ticks inside a bounded timeout.
    pub facade_heartbeat_interval_ms: u64,
    pub voice: VoiceServices,
    /// `false` makes it a project worker.
    pub personal_worker: bool,
    /// `true` makes it a worker that is reached over SSH.
    pub strict_auth: bool,
    /// `MAINFRAME_DEV_ORIGINS`.
    pub development_origins: &'static str,
    /// `Some` makes it a worker dedicated to that bot.
    pub shared_bot: Option<SharedBotConfig>,
}

impl Default for TestServerOptions {
    fn default() -> Self {
        Self {
            auth_secret: None,
            tunnel: None,
            port: 0,
            facade_heartbeat_interval_ms: mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS,
            voice: VoiceServices::default(),
            personal_worker: true,
            strict_auth: false,
            development_origins: "",
            shared_bot: None,
        }
    }
}

pub(super) fn port_tunnels(
    dir: &Path,
    stub: Option<TunnelStub>,
    broadcast: &tokio::sync::broadcast::Sender<DaemonEvent>,
) -> Arc<mainframe_launch::PortTunnelRegistry> {
    match stub {
        Some(stub) => build_port_tunnels(dir, stub, broadcast),
        None => Arc::new(mainframe_launch::PortTunnelRegistry::new(Arc::new(
            mainframe_launch::TunnelManager::new(None),
        ))),
    }
}

/// `PortTunnelRegistry` over a `TunnelManager` pointed at a stub script. The
/// stubs mirror `mainframe-launch`'s own, which are `cfg(test)`-private to that
/// crate and unreachable here.
fn build_port_tunnels(
    dir: &Path,
    stub: TunnelStub,
    broadcast: &tokio::sync::broadcast::Sender<DaemonEvent>,
) -> Arc<mainframe_launch::PortTunnelRegistry> {
    let log = dir.join("spawns.log");
    let (name, body) = match stub {
        TunnelStub::Counting => (
            "counting-cloudflared.sh",
            format!(
                "#!/bin/sh\necho \"spawn $*\" >> {log}\nn=$(wc -l < {log} | tr -d ' ')\necho \"https://abc-def$n.trycloudflare.com\"\necho 'Registered tunnel connection'\nexec sleep 100\n",
                log = log.to_string_lossy()
            ),
        ),
        TunnelStub::Silent => (
            "silent-cloudflared.sh",
            "#!/bin/sh\nexec sleep 100\n".to_string(),
        ),
    };
    let script = dir.join(name);
    mainframe_runtime::test_support::write_shell_script(&script, &body).unwrap();

    let tx = broadcast.clone();
    let manager = mainframe_launch::TunnelManager::with_config(
        Some(Arc::new(move |event| {
            let _ = tx.send(event);
        })),
        mainframe_launch::TunnelConfig {
            cloudflared_bin: script.to_string_lossy().into_owned(),
            dns_poll: Duration::from_millis(20),
            dns_timeout: Duration::from_millis(100),
            start_timeout: Duration::from_millis(3_000),
            ..Default::default()
        },
    );
    let manager = tunnel_stub::stub_network(manager);
    Arc::new(mainframe_launch::PortTunnelRegistry::new(Arc::new(manager)))
}
