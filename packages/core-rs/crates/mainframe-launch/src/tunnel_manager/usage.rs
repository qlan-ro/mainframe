use super::*;

const METRICS_MARKER: &str = "metrics server on ";
const TOTAL_REQUESTS: &str = "cloudflared_tunnel_total_requests";
const OPEN_REQUESTS: &str = "cloudflared_tunnel_concurrent_requests_per_tunnel";

/// What cloudflared has counted for one tunnel.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct TunnelUsage {
    /// Requests so far, as cloudflared prints it: only a change means anything.
    pub(crate) requests: String,
    /// A request is open now, such as a page's live-reload socket.
    pub(crate) open: bool,
}

/// The address of cloudflared's own counters, from the log line naming it.
pub(super) fn parse_metrics_address(line: &str) -> Option<String> {
    let (_, rest) = line.split_once(METRICS_MARKER)?;
    let (address, _) = rest.split_once("/metrics")?;
    Some(address.to_string())
}

fn parse_usage(metrics: &str) -> Option<TunnelUsage> {
    let value = |name: &str| {
        metrics
            .lines()
            .find_map(|line| line.strip_prefix(name)?.strip_prefix(' '))
            .map(str::trim)
    };
    Some(TunnelUsage {
        requests: value(TOTAL_REQUESTS)?.to_string(),
        open: value(OPEN_REQUESTS)? != "0",
    })
}

impl TunnelManager {
    /// How much an established tunnel has been visited. `None` when there is no
    /// tunnel or its cloudflared does not say.
    pub(crate) async fn usage(&self, label: &str) -> Option<TunnelUsage> {
        let address = self.tunnels.get(label)?.process.metrics.get()?.clone();
        let response = self
            .client
            .as_ref()
            .ok()?
            .get(format!("http://{address}/metrics"))
            .timeout(self.config.verify_timeout)
            .send()
            .await;
        let body = match response {
            Ok(response) => response.text().await,
            Err(error) => Err(error),
        };
        body.inspect_err(|error| tracing::debug!(label, ?error, "tunnel counters unreachable"))
            .ok()
            .and_then(|metrics| parse_usage(&metrics))
    }
}
