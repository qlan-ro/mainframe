use super::*;
use crate::launch_manager::preview_tunnel_label;
use crate::test_support::{recorder, recording_signal, write_ready_term_ignoring_cloudflared};
use crate::tunnel_manager::TunnelConfig;
use mainframe_types::events::DaemonEvent;
use mainframe_types::launch::LaunchConfiguration;
use std::time::Duration;

#[tokio::test]
async fn one_manager_per_project_and_path() {
    let registry = LaunchRegistry::new(Arc::new(|_ev: DaemonEvent| {}), None);
    assert!(registry.get("p1", "/wt/x").is_none());
    let a = registry.get_or_create("p1", "/wt/x");
    assert!(Arc::ptr_eq(&a, &registry.get_or_create("p1", "/wt/x")));
    assert!(Arc::ptr_eq(&a, &registry.get("p1", "/wt/x").unwrap()));
    // Two worktrees of one project must not share a manager.
    assert!(!Arc::ptr_eq(&a, &registry.get_or_create("p1", "/wt/y")));
}

#[tokio::test]
async fn shutdown_kills_a_launch_preview_tunnel_that_ignores_sigterm() {
    let dir = tempfile::tempdir().unwrap();
    let mut tunnels = TunnelManager::with_config(
        None,
        TunnelConfig {
            cloudflared_bin: write_ready_term_ignoring_cloudflared(dir.path()),
            dns_poll: Duration::from_millis(20),
            dns_timeout: Duration::from_millis(60),
            stop_grace: Duration::from_millis(500),
            ..TunnelConfig::default()
        },
    );
    let (signal, signals) = recording_signal();
    tunnels.set_signal(signal);
    let tunnels = Arc::new(tunnels);
    let (broadcast, events) = recorder();
    let registry = LaunchRegistry::new(broadcast, Some(tunnels.clone()));
    // Accepts connections through its backlog, so the launch's port wait passes.
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();

    registry
        .get_or_create("p1", "/tmp")
        .start(&LaunchConfiguration {
            name: "web".to_string(),
            runtime_executable: "sh".to_string(),
            runtime_args: vec!["-c".to_string(), "sleep 100".to_string()],
            port: Some(i64::from(port)),
            url: None,
            preview: Some(true),
            env: None,
        })
        .await
        .unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(20),
        async || {
            events
                .lock()
                .unwrap()
                .iter()
                .any(|e| matches!(e, DaemonEvent::LaunchTunnel { .. }))
        },
    )
    .await
    .expect("the preview tunnel should come up");
    let label = preview_tunnel_label("p1", "/tmp", "web");
    let pid = tunnels.pid_of(&label).unwrap();

    shutdown_launches_and_tunnels(&registry, &tunnels).await;

    assert_eq!(
        *signals.lock().unwrap(),
        vec![
            (pid, mainframe_runtime::process::Signal::Term),
            (pid, mainframe_runtime::process::Signal::Kill)
        ]
    );
    assert_eq!(tunnels.live_count(), 0);
    assert_eq!(tunnels.get_url(&label), None);
    assert!(
        registry.get("p1", "/tmp").is_none(),
        "shutdown clears the registry"
    );
}
