//! A port tunnel keeps its dev server's scheme, and a DNS check that timed out
//! stays `dns_verified: false` until a recheck actually resolves it.

use std::sync::atomic::{AtomicBool, Ordering};

use super::*;
use crate::test_support::{recorder, spawn_args};
use mainframe_types::events::{DaemonEvent, OriginScheme, TunnelState};

#[tokio::test]
async fn an_http_origin_keeps_its_plain_origin_and_skips_the_https_check() {
    let dir = tempfile::tempdir().unwrap();
    let refusing =
        TunnelManager::with_config(None, tunnel_config(write_counting_cloudflared(dir.path())))
            .with_origin_check(Arc::new(|_| Box::pin(async { Err("refused".to_string()) })));
    let registry = PortTunnelRegistry::new(Arc::new(refusing));

    registry.start(5173, scope("chat-1")).await.unwrap();

    assert_eq!(
        spawn_args(dir.path()),
        vec!["tunnel --url http://localhost:5173".to_string()]
    );
    assert_eq!(registry.list()[0].scheme, OriginScheme::Http);
}

#[tokio::test]
async fn once_stopped_a_port_reopens_over_the_other_scheme() {
    let dir = tempfile::tempdir().unwrap();
    let accepting =
        TunnelManager::with_config(None, tunnel_config(write_counting_cloudflared(dir.path())))
            .with_origin_check(Arc::new(|_| Box::pin(async { Ok(()) })));
    let registry = PortTunnelRegistry::new(Arc::new(accepting));
    let https = PortTunnelRequest {
        consumer: Some("tab".to_string()),
        scheme: OriginScheme::Https,
    };

    registry.start(8443, scope("chat-1")).await.unwrap();
    registry.stop(8443).await;
    registry
        .start_with(8443, scope("chat-1"), https)
        .await
        .unwrap();

    assert_eq!(registry.list()[0].scheme, OriginScheme::Https);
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
    let dns = resolves.clone();
    let manager = TunnelManager::with_config(
        Some(broadcast),
        TunnelConfig {
            dns_poll: Duration::from_millis(10),
            dns_timeout: Duration::from_millis(50),
            ..tunnel_config(write_counting_cloudflared(dir.path()))
        },
    )
    .with_dns_lookup(Arc::new(move |_hostname| {
        let resolves = dns.load(Ordering::SeqCst);
        Box::pin(async move { resolves })
    }));
    let registry = PortTunnelRegistry::new(Arc::new(manager));

    registry.start(5173, scope("chat-1")).await.unwrap();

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
