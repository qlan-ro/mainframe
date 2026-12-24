use super::*;
use crate::test_support::{
    closed_port, web_server, write_counting_cloudflared, write_silent_cloudflared,
};
use crate::tunnel_manager::TunnelConfig;
use mainframe_runtime::process::Target;

/// A manager whose previews open tunnels with the `cloudflared_bin` stand-in.
fn preview_manager(
    cloudflared_bin: String,
) -> (
    LaunchManager,
    Arc<TunnelManager>,
    Arc<StdMutex<Vec<DaemonEvent>>>,
) {
    let tunnels = Arc::new(TunnelManager::with_config(
        None,
        TunnelConfig {
            cloudflared_bin,
            dns_poll: Duration::from_millis(20),
            dns_timeout: Duration::from_millis(60),
            ..TunnelConfig::default()
        },
    ));
    let (broadcast, events) = recorder();
    let manager = LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        broadcast,
        Some(tunnels.clone()),
        None,
        None,
        LaunchTimings {
            port_poll: Duration::from_millis(20),
            tunnel_retry: Duration::from_millis(100),
            ..LaunchTimings::default()
        },
    );
    (manager, tunnels, events)
}

/// What clients were told about the preview tunnel: each address or failure.
fn tunnel_reports(events: &StdMutex<Vec<DaemonEvent>>) -> Vec<String> {
    events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|event| match event {
            DaemonEvent::LaunchTunnel { url, .. } => Some(url.clone()),
            DaemonEvent::LaunchTunnelFailed { error, .. } => Some(error.clone()),
            _ => None,
        })
        .collect()
}

/// The stop ends the tunnel's start with an error. Sent after `stopped`, it
/// would show on the stopped preview and again on its next run.
#[tokio::test]
async fn stopping_a_preview_while_its_tunnel_starts_reports_no_failure() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, tunnels, events) = preview_manager(write_silent_cloudflared(dir.path()));
    manager.start(&web_server(closed_port())).await.unwrap();
    wait_until(|| tunnels.live_count() == 1).await;

    manager.stop("web").await;

    let reported = mainframe_runtime::test_support::poll_until(
        Duration::from_millis(500),
        Duration::from_millis(10),
        async || !tunnel_reports(&events).is_empty(),
    )
    .await;
    assert!(reported.is_err(), "{:?}", tunnel_reports(&events));
}

#[tokio::test]
async fn a_preview_tunnel_that_dies_is_replaced_after_a_growing_wait_and_a_failed_replacement_is_reported()
 {
    let dir = tempfile::tempdir().unwrap();
    let cloudflared = write_counting_cloudflared(dir.path());
    let (manager, tunnels, events) = preview_manager(cloudflared.clone());
    let label = preview_tunnel_label("proj-1", "/tmp", "web");
    let kill_tunnel = || {
        let pid = tunnels.pid_of(&label).expect("the tunnel is open");
        mainframe_runtime::process::signal(Target::Pid(pid), Signal::Kill).unwrap();
    };
    manager.start(&web_server(closed_port())).await.unwrap();
    wait_until(|| tunnel_reports(&events).len() == 1).await;

    let first_death = Instant::now();
    kill_tunnel();
    wait_until(|| tunnel_reports(&events).len() == 2).await;
    assert!(first_death.elapsed() >= Duration::from_millis(100));
    std::fs::remove_file(cloudflared).unwrap();
    let second_death = Instant::now();
    kill_tunnel();
    wait_until(|| tunnel_reports(&events).len() == 3).await;
    assert!(second_death.elapsed() >= Duration::from_millis(200));

    let reports = tunnel_reports(&events);
    assert_eq!(
        reports[..2],
        [
            "https://abc-def1.trycloudflare.com",
            "https://abc-def2.trycloudflare.com"
        ]
    );
    assert!(
        reports[2].starts_with("cloudflared not found"),
        "{reports:?}"
    );
    manager.stop_all().await;
}
