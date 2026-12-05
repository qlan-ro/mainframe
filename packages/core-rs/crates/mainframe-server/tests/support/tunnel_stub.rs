//! What the `TunnelStub::Counting` script recorded: one `spawns.log` line per
//! spawn, holding its arguments; and the stub's HTTPS origin check.

use std::sync::Arc;

use super::TestServer;

/// The port whose HTTPS origin the stub tunnel manager refuses to trust.
pub const UNTRUSTED_HTTPS_PORT: u16 = 9443;

/// The stub manager's network: DNS "resolves" at once, so starts are fast and
/// `dnsVerified` deterministic, and the HTTPS origin check needs no TLS server.
pub fn stub_network(manager: mainframe_launch::TunnelManager) -> mainframe_launch::TunnelManager {
    manager
        .with_dns_lookup(Arc::new(|_| Box::pin(async { true })))
        .with_origin_check(origin_check())
}

/// Every HTTPS origin is trusted except on [`UNTRUSTED_HTTPS_PORT`], which
/// stands for a self-signed dev server.
fn origin_check() -> mainframe_launch::OriginCheckFn {
    Arc::new(|port| {
        Box::pin(async move {
            if port == UNTRUSTED_HTTPS_PORT {
                Err(format!("The dev server on port {port} is self-signed"))
            } else {
                Ok(())
            }
        })
    })
}

impl TestServer {
    fn tunnel_spawn_log(&self) -> String {
        std::fs::read_to_string(self.data_dir.path().join("spawns.log")).unwrap_or_default()
    }

    /// How many times the `TunnelStub::Counting` script has been spawned.
    pub fn tunnel_spawn_count(&self) -> usize {
        self.tunnel_spawn_log().lines().count()
    }

    /// The arguments of each `TunnelStub::Counting` spawn, in order.
    pub fn tunnel_spawn_args(&self) -> Vec<String> {
        self.tunnel_spawn_log()
            .lines()
            .map(|line| line.trim_start_matches("spawn").trim().to_string())
            .collect()
    }
}
