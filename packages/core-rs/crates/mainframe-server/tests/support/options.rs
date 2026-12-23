//! What a test can choose about the server it spawns.

use std::sync::Arc;

/// Which stand-in `cloudflared` a tunnel-enabled harness spawns.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum TunnelStub {
    /// Prints a distinct URL per invocation and appends to `spawns.log`, so tests
    /// can count spawns and tell a reused tunnel from a respawned one.
    Counting,
    /// Never prints a URL, so the tunnel stays mid-start.
    Silent,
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
    pub voice: Arc<mainframe_server::voice::VoiceService>,
}

impl Default for TestServerOptions {
    fn default() -> Self {
        Self {
            auth_secret: None,
            tunnel: None,
            port: 0,
            facade_heartbeat_interval_ms: mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS,
            voice: Arc::default(),
        }
    }
}
