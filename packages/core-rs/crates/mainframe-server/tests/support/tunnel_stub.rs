//! What the `TunnelStub::Counting` script recorded: one `spawns.log` line per
//! spawn, holding its arguments.

use super::TestServer;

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
