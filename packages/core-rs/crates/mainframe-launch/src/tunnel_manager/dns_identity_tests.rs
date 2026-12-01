//! A DNS check speaks only for the tunnel it checked (#438). When another
//! tunnel takes the label while the check runs, the check must neither mark
//! the replacement checked nor publish its outcome.

use super::*;

const LABEL: &str = "port:5173";
const REPLACEMENT_URL: &str = "https://replacement.trycloudflare.com";

/// A replacement tunnel, registered but still waiting for its own DNS check.
fn replacement() -> ManagedTunnel {
    ManagedTunnel {
        process: TunnelProcess::exited_for_test(),
        url: REPLACEMENT_URL.to_string(),
        ready: false,
        dns_verified: None,
    }
}

/// DNS that resolves, but only after a replacement took the label.
fn dns_replacing(tunnels: Arc<DashMap<String, ManagedTunnel>>) -> DnsLookupFn {
    Arc::new(move |_hostname| {
        tunnels.insert(LABEL.to_string(), replacement());
        Box::pin(async { true })
    })
}

fn dns_events_for(events: &[DaemonEvent]) -> Vec<Option<String>> {
    events
        .iter()
        .filter_map(|event| match event {
            DaemonEvent::TunnelStatus {
                state: TunnelState::DnsVerified,
                label,
                url,
                ..
            } if label == LABEL => Some(url.clone()),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn a_start_check_leaves_a_replacement_unchecked_and_unannounced() {
    let dir = tempfile::tempdir().unwrap();
    let (broadcast, events) = recorder();
    let manager = TunnelManager::with_config(
        Some(broadcast),
        TunnelConfig {
            cloudflared_bin: write_counting_cloudflared(dir.path()),
            dns_poll: Duration::from_millis(10),
            dns_timeout: Duration::from_millis(500),
            start_timeout: Duration::from_millis(3_000),
            ..TunnelConfig::default()
        },
    );
    let tunnels = manager.tunnels.clone();
    let manager = manager.with_dns_lookup(dns_replacing(tunnels));

    let _ = manager.start(5173, LABEL, None).await;

    {
        let tunnel = manager
            .tunnels
            .get(LABEL)
            .expect("the replacement holds the label");
        assert_eq!(tunnel.url, REPLACEMENT_URL);
        assert!(!tunnel.ready, "the replacement's own check has not run");
        assert_eq!(tunnel.dns_verified, None);
    }
    assert_eq!(
        dns_events_for(&events.lock().unwrap()),
        Vec::<Option<String>>::new(),
        "the first tunnel's check must not be published once it was replaced"
    );
    manager.stop_all().await;
}

#[tokio::test]
async fn a_recheck_leaves_a_replacement_unchecked_and_unannounced() {
    let (broadcast, events) = recorder();
    let manager = TunnelManager::new(Some(broadcast));
    manager.tunnels.insert(
        LABEL.to_string(),
        ManagedTunnel {
            process: TunnelProcess::exited_for_test(),
            url: "https://first.trycloudflare.com".to_string(),
            ready: true,
            dns_verified: Some(false),
        },
    );
    let tunnels = manager.tunnels.clone();
    let manager = manager.with_dns_lookup(dns_replacing(tunnels));

    assert_eq!(manager.recheck_dns(LABEL).await, None);

    assert_eq!(manager.dns_verified(LABEL), None);
    assert_eq!(
        dns_events_for(&events.lock().unwrap()),
        Vec::<Option<String>>::new()
    );
}

/// The outcome is published while the tunnel's entry is still held, so a
/// replacement (which must take that entry to register) can only publish
/// after it: a client never sees a stale check after a replacement's state.
#[tokio::test]
async fn a_recheck_publishes_before_a_replacement_can_register() {
    let manager = Arc::new(std::sync::OnceLock::<Arc<TunnelManager>>::new());
    let held_at_publish = Arc::new(StdMutex::new(Vec::new()));
    let (seen, probe) = (held_at_publish.clone(), manager.clone());
    let broadcast: BroadcastFn = Arc::new(move |event| {
        if let DaemonEvent::TunnelStatus {
            state: TunnelState::DnsVerified,
            ..
        } = event
        {
            let tunnels = &probe.get().expect("manager installed").tunnels;
            seen.lock()
                .unwrap()
                .push(tunnels.try_get_mut(LABEL).is_locked());
        }
    });
    let built =
        TunnelManager::new(Some(broadcast)).with_dns_lookup(Arc::new(|_| Box::pin(async { true })));
    built.tunnels.insert(
        LABEL.to_string(),
        ManagedTunnel {
            process: TunnelProcess::exited_for_test(),
            url: "https://first.trycloudflare.com".to_string(),
            ready: true,
            dns_verified: Some(false),
        },
    );
    let _ = manager.set(Arc::new(built));

    let recheck = manager.get().unwrap().recheck_dns(LABEL).await;

    assert_eq!(recheck.map(|r| r.resolved), Some(true));
    assert_eq!(*held_at_publish.lock().unwrap(), vec![true]);
}
