//! Run previews are isolated by project, effective path and config name: two
//! configs both named `web`, in different projects and worktrees, each keep
//! their own tunnel through a restart or stop of the other.

use super::*;
use crate::launch_manager::preview_tunnel_label;
use crate::test_support::{recorder, write_counting_cloudflared};
use crate::tunnel_manager::TunnelConfig;
use mainframe_types::events::DaemonEvent;
use mainframe_types::launch::LaunchConfiguration;
use std::collections::HashMap;
use std::time::Duration;

fn web(port: u16) -> LaunchConfiguration {
    LaunchConfiguration {
        name: "web".to_string(),
        runtime_executable: "sh".to_string(),
        runtime_args: vec!["-c".to_string(), "sleep 100".to_string()],
        port: Some(i64::from(port)),
        url: None,
        preview: Some(true),
        env: None,
    }
}

/// The latest `launch.tunnel` URL per `(project, path)`.
fn tunnel_urls(events: &[DaemonEvent]) -> HashMap<(String, String), String> {
    let mut urls = HashMap::new();
    for event in events {
        if let DaemonEvent::LaunchTunnel {
            project_id,
            effective_path,
            url,
            ..
        } = event
        {
            urls.insert((project_id.clone(), effective_path.clone()), url.clone());
        }
    }
    urls
}

async fn wait_for_tunnel_events(events: &Arc<std::sync::Mutex<Vec<DaemonEvent>>>, count: usize) {
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(20),
        async || {
            events
                .lock()
                .unwrap()
                .iter()
                .filter(|e| matches!(e, DaemonEvent::LaunchTunnel { .. }))
                .count()
                >= count
        },
    )
    .await
    .expect("the preview tunnels should come up");
}

#[test]
fn preview_labels_never_collide_across_scopes() {
    let pairs = [
        ("separator in path", ("p", "/a:b", "c"), ("p", "/a", "b:c")),
        ("project", ("p1", "/w", "web"), ("p2", "/w", "web")),
    ];
    for (name, (p1, w1, c1), (p2, w2, c2)) in pairs {
        let label = preview_tunnel_label(p1, w1, c1);
        assert_ne!(label, preview_tunnel_label(p2, w2, c2), "{name}");
        assert!(label.starts_with("preview:"), "{name}");
    }
}

#[tokio::test]
async fn same_named_previews_in_two_scopes_keep_their_own_tunnels() {
    let dir = tempfile::tempdir().unwrap();
    let tunnels = Arc::new(TunnelManager::with_config(
        None,
        TunnelConfig {
            cloudflared_bin: write_counting_cloudflared(dir.path()),
            dns_poll: Duration::from_millis(20),
            dns_timeout: Duration::from_millis(60),
            ..TunnelConfig::default()
        },
    ));
    let (broadcast, events) = recorder();
    let registry = LaunchRegistry::new(broadcast, Some(tunnels.clone()));
    let listener_a = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let listener_b = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port_a = listener_a.local_addr().unwrap().port();
    let port_b = listener_b.local_addr().unwrap().port();
    let worktree_a = tempfile::tempdir().unwrap();
    let worktree_b = tempfile::tempdir().unwrap();
    let path_a = worktree_a.path().to_string_lossy().into_owned();
    let path_b = worktree_b.path().to_string_lossy().into_owned();
    let a = registry.get_or_create("project-a", &path_a);
    let b = registry.get_or_create("project-b", &path_b);
    let label_a = preview_tunnel_label("project-a", &path_a, "web");
    let label_b = preview_tunnel_label("project-b", &path_b, "web");

    a.start(&web(port_a)).await.unwrap();
    wait_for_tunnel_events(&events, 1).await;
    b.start(&web(port_b)).await.unwrap();
    wait_for_tunnel_events(&events, 2).await;

    let first = tunnel_urls(&events.lock().unwrap());
    let url_a = first[&("project-a".to_string(), path_a.clone())].clone();
    let url_b = first[&("project-b".to_string(), path_b.clone())].clone();
    assert_ne!(url_a, url_b, "each scope gets its own tunnel");
    assert_eq!(
        tunnels.live_count(),
        2,
        "starting B must not kill A's tunnel"
    );
    assert_eq!(tunnels.get_url(&label_a), Some(url_a.clone()));
    assert_eq!(tunnels.get_url(&label_b), Some(url_b.clone()));

    // Refresh A: B keeps its tunnel and URL while A gets a new one.
    a.stop("web").await;
    assert_eq!(tunnels.get_url(&label_a), None);
    assert_eq!(
        tunnels.get_url(&label_b),
        Some(url_b.clone()),
        "stopping A left B alone"
    );
    a.start(&web(port_a)).await.unwrap();
    wait_for_tunnel_events(&events, 3).await;
    assert_eq!(tunnels.get_url(&label_b), Some(url_b.clone()));
    assert_eq!(tunnels.live_count(), 2);

    // Stop B: A keeps its (new) tunnel.
    let url_a_after = tunnels.get_url(&label_a).expect("A's restarted tunnel");
    b.stop("web").await;
    assert_eq!(tunnels.get_url(&label_b), None);
    assert_eq!(tunnels.get_url(&label_a), Some(url_a_after));
    assert_eq!(tunnels.live_count(), 1);

    registry.stop_all().await;
    tunnels.stop_all().await;
}
