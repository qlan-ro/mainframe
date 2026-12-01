//! A port tunnel whose DNS check timed out stays `dns_verified: false` —
//! in its event and in the listing — until a recheck actually resolves it.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use super::{PortTunnelRegistry, PortTunnelScope};
use crate::test_support::{recorder, write_counting_cloudflared};
use crate::tunnel_manager::{DnsLookupFn, TunnelConfig, TunnelManager};
use mainframe_types::events::{DaemonEvent, TunnelState};

fn scope() -> PortTunnelScope {
    PortTunnelScope {
        project_id: "proj-1".to_string(),
        chat_id: "chat-1".to_string(),
    }
}

/// DNS that resolves only once `resolves` is set.
fn scripted_dns(resolves: Arc<AtomicBool>) -> DnsLookupFn {
    Arc::new(move |_hostname| {
        let resolves = resolves.clone();
        Box::pin(async move { resolves.load(Ordering::SeqCst) })
    })
}

fn dns_events(events: &[DaemonEvent]) -> Vec<Option<bool>> {
    events
        .iter()
        .filter_map(|event| match event {
            DaemonEvent::TunnelStatus {
                state: TunnelState::DnsVerified,
                label,
                dns_verified,
                ..
            } if label == "port:5173" => Some(*dns_verified),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn a_dns_timeout_is_reported_until_a_recheck_resolves() {
    let dir = tempfile::tempdir().unwrap();
    let resolves = Arc::new(AtomicBool::new(false));
    let (broadcast, events) = recorder();
    let manager = TunnelManager::with_config(
        Some(broadcast),
        TunnelConfig {
            cloudflared_bin: write_counting_cloudflared(dir.path()),
            dns_poll: Duration::from_millis(10),
            dns_timeout: Duration::from_millis(50),
            start_timeout: Duration::from_millis(3_000),
            ..TunnelConfig::default()
        },
    )
    .with_dns_lookup(scripted_dns(resolves.clone()));
    let registry = PortTunnelRegistry::new(Arc::new(manager));

    registry.start(5173, scope()).await.unwrap();

    // The timed-out check is reported as such, not as verified.
    assert_eq!(dns_events(&events.lock().unwrap()), vec![Some(false)]);
    assert_eq!(registry.list()[0].dns_verified, Some(false));

    // A retry while DNS still fails changes nothing.
    let recheck = registry.recheck_dns(5173).await.unwrap();
    assert!(!recheck.resolved);
    assert_eq!(
        recheck.url, "https://abc-def1.trycloudflare.com",
        "bound to the tunnel it checked"
    );
    assert_eq!(registry.list()[0].dns_verified, Some(false));

    // DNS propagates: the next retry verifies it, and only then.
    resolves.store(true, Ordering::SeqCst);
    assert_eq!(
        registry.recheck_dns(5173).await.map(|r| r.resolved),
        Some(true)
    );
    assert_eq!(registry.list()[0].dns_verified, Some(true));
    assert_eq!(
        dns_events(&events.lock().unwrap()),
        vec![Some(false), Some(false), Some(true)]
    );
}

#[tokio::test]
async fn a_recheck_needs_an_established_tunnel() {
    let dir = tempfile::tempdir().unwrap();
    let manager = TunnelManager::with_config(
        None,
        TunnelConfig {
            cloudflared_bin: write_counting_cloudflared(dir.path()),
            ..TunnelConfig::default()
        },
    );
    let registry = PortTunnelRegistry::new(Arc::new(manager));

    assert_eq!(registry.recheck_dns(5173).await, None);
}
