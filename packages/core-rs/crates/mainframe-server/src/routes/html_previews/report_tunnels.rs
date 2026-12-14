use mainframe_launch::PortTunnelEntryInfo;
use sha2::{Digest, Sha256};

use crate::ctx::AppCtx;

const BLOCKED: &str = "'none'";

pub(super) fn connections(ctx: &AppCtx, requested: Option<&str>) -> String {
    let Some(digest) = requested.filter(|s| s.len() == 64 && ctx.core.port != 0) else {
        return BLOCKED.into();
    };
    sources(
        digest,
        ctx.infra.port_tunnels.list(),
        ctx.core.port,
        ctx.infra.tunnel_manager.get_url("daemon").as_deref(),
    )
}

fn sources(
    digest: &str,
    entries: Vec<PortTunnelEntryInfo>,
    daemon_port: u16,
    daemon_url: Option<&str>,
) -> String {
    let mut urls: Vec<_> = entries
        .into_iter()
        .filter(|t| {
            t.ready && t.dns_verified == Some(true) && t.port >= 1024 && t.port != daemon_port
        })
        .filter_map(|t| t.url)
        .filter(|url| Some(url.as_str()) != daemon_url && quick_tunnel(url))
        .collect();
    urls.sort_unstable();
    urls.dedup();
    let allowed = urls.join(" ");
    // The public host must not advertise tunnel addresses to callers who don't know them.
    if allowed.len() > 4096
        || allowed.is_empty()
        || Sha256::digest(allowed.as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
            != digest
    {
        return BLOCKED.into();
    }
    allowed
}

fn quick_tunnel(url: &str) -> bool {
    url.strip_prefix("https://")
        .and_then(|host| host.strip_suffix(".trycloudflare.com"))
        .is_some_and(|label| {
            (1..=63).contains(&label.len())
                && label
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_types::events::OriginScheme;

    #[test]
    fn report_connections_require_the_current_verified_dev_tunnels() {
        let digest = "ad49629e3ee87cdb77c3521725b053bfabbe1b5000b70705de1ad62bcb4a97ec";
        let url = "https://guide.trycloudflare.com";
        let dev = PortTunnelEntryInfo {
            port: 5000,
            ready: true,
            dns_verified: Some(true),
            url: Some(url.into()),
            scheme: OriginScheme::Http,
        };
        let entries = vec![
            dev.clone(),
            PortTunnelEntryInfo {
                port: 4321,
                url: Some("https://daemon.trycloudflare.com".into()),
                ..dev.clone()
            },
            PortTunnelEntryInfo {
                ready: false,
                url: Some("https://starting.trycloudflare.com".into()),
                ..dev.clone()
            },
            PortTunnelEntryInfo {
                dns_verified: Some(false),
                url: Some("https://unverified.trycloudflare.com".into()),
                ..dev.clone()
            },
            PortTunnelEntryInfo {
                url: Some("https://*.trycloudflare.com".into()),
                ..dev.clone()
            },
        ];
        assert_eq!(sources(digest, entries, 4321, None), url);
        assert_eq!(sources(digest, vec![], 4321, None), BLOCKED);
        assert_eq!(sources(digest, vec![dev.clone()], 4321, Some(url)), BLOCKED);
        assert_eq!(sources("stale", vec![dev], 4321, None), BLOCKED);
    }
}
