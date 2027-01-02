//! Closing the pinned tunnels nobody visits, measured by cloudflared's counters.

use std::sync::Mutex;

use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};

use super::*;
use crate::test_support::write_metered_cloudflared;

/// Serves `(requests, open)` the way cloudflared does, and returns its address.
async fn serve_counters(counters: Arc<Mutex<(u32, u32)>>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap().to_string();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let (requests, open) = *counters.lock().unwrap();
            let body = format!(
                "# TYPE cloudflared_tunnel_total_requests counter\ncloudflared_tunnel_concurrent_requests_per_tunnel {open}\ncloudflared_tunnel_total_requests {requests}\n"
            );
            let mut request = [0; 1024];
            let _ = socket.read(&mut request).await;
            let head = format!(
                "HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: {}\r\n\r\n",
                body.len()
            );
            let _ = socket.write_all((head + &body).as_bytes()).await;
        }
    });
    address
}

struct Fixture {
    _dir: tempfile::TempDir,
    manager: Arc<TunnelManager>,
    registry: Arc<PortTunnelRegistry>,
    counters: Arc<Mutex<(u32, u32)>>,
}

impl Fixture {
    async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let counters = Arc::new(Mutex::new((0, 0)));
        let address = serve_counters(counters.clone()).await;
        let (manager, registry) = registry_with(write_metered_cloudflared(dir.path(), &address));
        Self {
            _dir: dir,
            manager,
            registry,
            counters,
        }
    }

    async fn check(&self, counters: (u32, u32), limit: Duration) -> bool {
        *self.counters.lock().unwrap() = counters;
        self.registry.release_idle(limit, false).await;
        self.manager.get_url(&port_tunnel_label(5173)).is_some()
    }
}

#[tokio::test]
async fn a_chat_links_tunnel_closes_once_its_visits_stop() {
    let tunnel = Fixture::new().await;
    tunnel.registry.start(5173, scope("chat-a")).await.unwrap();
    let hour = Duration::from_secs(3_600);

    for (name, counters, limit) in [
        ("first measured", (0, 0), Duration::ZERO),
        ("visited since", (3, 0), Duration::ZERO),
        ("a page still connected", (3, 1), Duration::ZERO),
        ("quiet, but not for long enough", (3, 0), hour),
    ] {
        assert!(tunnel.check(counters, limit).await, "{name}");
    }
    // Asked for again: the clock starts over.
    tunnel.registry.start(5173, scope("chat-a")).await.unwrap();
    assert!(tunnel.check((3, 0), Duration::ZERO).await, "just reopened");

    assert!(!tunnel.check((3, 0), Duration::ZERO).await);
    assert_eq!(tunnel.registry.list(), vec![]);
}

#[tokio::test]
async fn an_unused_tunnel_stays_up_for_the_tab_showing_it() {
    let tunnel = Fixture::new().await;
    tunnel.registry.start(5173, scope("chat-a")).await.unwrap();
    tunnel
        .registry
        .start_with(5173, scope("chat-a"), consumer("tab"))
        .await
        .unwrap();

    for _ in 0..3 {
        assert!(tunnel.check((0, 0), Duration::ZERO).await);
    }

    // The pin is gone, so the tab was its last holder.
    assert_eq!(
        tunnel.registry.release(5173, "tab").await,
        PortTunnelRelease::Released { stopped: true }
    );
}

#[tokio::test]
async fn a_tabs_tunnel_closes_once_its_app_is_gone_and_nobody_visits() {
    let tunnel = Fixture::new().await;
    tunnel
        .registry
        .start_with(5173, scope("chat-a"), consumer("tab"))
        .await
        .unwrap();
    for (name, counters, apps_gone, up) in [
        ("its app is there", (0, 0), false, true),
        ("its app is still there", (0, 0), false, true),
        ("somebody visits", (2, 1), true, true),
        ("quiet again", (2, 0), true, false),
    ] {
        *tunnel.counters.lock().unwrap() = counters;
        tunnel
            .registry
            .release_idle(Duration::ZERO, apps_gone)
            .await;
        let url = tunnel.manager.get_url(&port_tunnel_label(5173));
        assert_eq!(url.is_some(), up, "{name}");
    }
}

/// The time without visits counts while the app is there too, not from when it left.
#[tokio::test]
async fn a_tabs_tunnel_closes_at_the_first_check_after_its_app_was_away_for_long() {
    let tunnel = Fixture::new().await;
    let request = consumer("tab");
    let start = tunnel.registry.start_with(5173, scope("chat-a"), request);
    start.await.unwrap();

    assert!(tunnel.check((0, 0), Duration::ZERO).await);
    tunnel.registry.release_idle(Duration::ZERO, true).await;

    assert_eq!(tunnel.registry.list(), vec![]);
}

#[tokio::test]
async fn a_tunnel_that_cannot_be_measured_stays_up() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_counting_cloudflared(dir.path()));
    registry.start(5173, scope("chat-a")).await.unwrap();

    for _ in 0..3 {
        registry.release_idle(Duration::ZERO, true).await;
    }

    assert!(manager.get_url(&port_tunnel_label(5173)).is_some());
}
