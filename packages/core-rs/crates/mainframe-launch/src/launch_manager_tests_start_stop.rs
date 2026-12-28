use super::*;
use crate::test_support::{closed_port, web_server};

#[tokio::test]
async fn restart_during_stop_teardown_respawns_after_exit() {
    let (broadcast, events) = recorder();
    let manager = Arc::new(LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        broadcast,
        None,
        None,
        None,
        LaunchTimings {
            stop_grace: Duration::from_millis(300),
            ..LaunchTimings::default()
        },
    ));

    let config = cfg(
        "server",
        "trap '' TERM; printf ready; while :; do sleep 0.2; done",
        None,
    );
    manager.start(&config).await.unwrap();
    assert_eq!(manager.get_status("server"), LaunchProcessStatus::Running);
    wait_until(|| {
        output_events(&events)
            .iter()
            .any(|(_, data)| data.contains("ready"))
    })
    .await;

    let stop_manager = manager.clone();
    let stop_task = tokio::spawn(async move { stop_manager.stop("server").await });

    wait_until(|| manager.get_status("server") == LaunchProcessStatus::Stopped).await;
    manager.start(&config).await.unwrap();

    stop_task.await.unwrap();

    assert_eq!(manager.get_status("server"), LaunchProcessStatus::Running);

    let statuses = status_events(&events);
    let stopped_idx = statuses
        .iter()
        .position(|(name, status)| name == "server" && *status == LaunchProcessStatus::Stopped)
        .expect("expected a Stopped status event");
    assert!(
        statuses[stopped_idx + 1..]
            .iter()
            .any(|(name, status)| name == "server" && *status == LaunchProcessStatus::Starting),
        "expected a Starting event after the Stopped event"
    );

    manager.stop("server").await;
}

#[tokio::test]
async fn retains_failed_status_after_exit() {
    let (broadcast, _events) = recorder();
    let manager = manager(broadcast);
    manager
        .start(&cfg("fail-fast", "exit 1", None))
        .await
        .unwrap();
    wait_until(|| manager.get_status("fail-fast") == LaunchProcessStatus::Failed).await;
    assert_eq!(manager.get_status("fail-fast"), LaunchProcessStatus::Failed);
    assert_eq!(
        manager.get_all_statuses().get("fail-fast").copied(),
        Some(LaunchProcessStatus::Failed)
    );
    assert_eq!(
        manager.get_status("never-started"),
        LaunchProcessStatus::Stopped
    );
}

/// A launch pid that no longer leads a process group (the group is gone, the
/// pid reused by an unrelated process) must not be signalled as a bare pid.
#[tokio::test]
async fn signal_group_does_not_fall_back_to_the_pid_when_the_group_is_gone() {
    // Spawned without its own group, so no group carries this pid's id.
    let mut unrelated = std::process::Command::new("sleep")
        .arg("30")
        .spawn()
        .unwrap();

    signal_group(Some(unrelated.id()), Signal::Kill);

    // Give the unrelated sleep child time to react to a wrongly targeted signal.
    tokio::time::sleep(Duration::from_millis(100)).await;
    let still_running = unrelated.try_wait().unwrap().is_none();
    unrelated.kill().unwrap();
    unrelated.wait().unwrap();
    assert!(still_running, "the bare pid was signalled");
}

fn port_timings(port_timeout: Duration) -> LaunchTimings {
    LaunchTimings {
        port_poll: Duration::from_millis(20),
        port_timeout,
        ..LaunchTimings::default()
    }
}

#[tokio::test]
async fn running_waits_for_the_port_and_survives_a_caller_that_stops_waiting() {
    let (broadcast, _events) = recorder();
    let manager = LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        broadcast.clone(),
        None,
        None,
        None,
        port_timings(Duration::from_secs(10)),
    );
    tokio::time::timeout(
        Duration::from_secs(5),
        manager.start(&web_server(closed_port())),
    )
    .await
    .expect("a listening port ends the wait well before its timeout")
    .unwrap();
    assert_eq!(manager.get_status("web"), LaunchProcessStatus::Running);
    manager.stop_all().await;

    // The launch route awaits `start`, so a client that disconnects while the
    // port is awaited drops it. The process used to stay `starting` forever.
    let manager = LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        broadcast,
        None,
        None,
        None,
        port_timings(Duration::from_millis(400)),
    );
    let config = cfg("server", "sleep 100", Some(closed_port()));
    tokio::select! {
        ended = manager.start(&config) => panic!("start should still be awaiting the port: {ended:?}"),
        () = wait_until(|| manager.get_status("server") == LaunchProcessStatus::Starting) => {}
    }

    wait_until(|| manager.get_status("server") == LaunchProcessStatus::Running).await;
    manager.stop_all().await;
}

#[tokio::test]
async fn stopping_a_preview_while_its_port_is_awaited_opens_no_tunnel() {
    use crate::test_support::{spawn_count, write_counting_cloudflared};
    let dir = tempfile::tempdir().unwrap();
    let tunnels = Arc::new(TunnelManager::with_config(
        None,
        crate::tunnel_manager::TunnelConfig {
            cloudflared_bin: write_counting_cloudflared(dir.path()),
            ..Default::default()
        },
    ));
    let (broadcast, events) = recorder();
    let manager = Arc::new(LaunchManager::with_timings(
        "proj-1",
        "/tmp",
        broadcast,
        Some(tunnels.clone()),
        None,
        None,
        port_timings(Duration::from_secs(10)),
    ));
    let mut config = cfg("web", "printf up; sleep 100", Some(closed_port()));
    config.preview = Some(true);

    let starting = tokio::spawn({
        let manager = manager.clone();
        async move { manager.start(&config).await }
    });
    wait_until(|| output_events(&events).iter().any(|(_, d)| d.contains("up"))).await;
    manager.stop("web").await;
    starting.await.unwrap().unwrap();

    // The old code opened the tunnel right after the port wait gave up.
    let spawned = mainframe_runtime::test_support::poll_until(
        Duration::from_millis(500),
        Duration::from_millis(10),
        async || spawn_count(dir.path()) > 0,
    )
    .await;
    assert!(
        spawned.is_err(),
        "a stopped launch must not open a preview tunnel"
    );
    assert_eq!(tunnels.get_url("preview:web"), None);
}

#[tokio::test]
async fn a_restart_waits_for_the_stopped_server_to_let_go_of_its_port() {
    let (broadcast, _events) = recorder();
    let timings = port_timings(Duration::from_millis(100));
    let manager =
        LaunchManager::with_timings("proj-1", "/tmp", broadcast, None, None, None, timings);
    let port = closed_port();
    let config = cfg("web", "sleep 100", Some(port));
    manager.start(&config).await.unwrap();
    // Another process holds the port: a listener of this one could be inherited by a program another test starts.
    let holder = web_server(port);
    let mut holder = std::process::Command::new(holder.runtime_executable)
        .args(holder.runtime_args)
        .spawn()
        .unwrap();
    let address = u16::try_from(port).unwrap();
    wait_until(|| std::net::TcpStream::connect(("127.0.0.1", address)).is_ok()).await;
    manager.stop("web").await;

    let mut restart = Box::pin(manager.start(&config));
    let early = tokio::time::timeout(Duration::from_millis(200), &mut restart).await;
    assert!(early.is_err(), "the port is still held: {early:?}");
    holder.kill().unwrap();
    holder.wait().unwrap();
    restart.await.unwrap();

    assert_eq!(manager.get_status("web"), LaunchProcessStatus::Running);
    manager.stop_all().await;
}

/// The stand-in only sleeps; no container engine is involved.
#[tokio::test]
async fn compose_starts_on_a_port_its_running_containers_already_publish() {
    let containers = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = i64::from(containers.local_addr().unwrap().port());
    let dir = tempfile::tempdir().unwrap();
    let docker = dir.path().join("docker");
    write_executable(&docker, "exec sleep 100\n");
    let mut config = launch_cfg("stack", &docker.to_string_lossy(), &["compose", "up"]);
    config.port = Some(port);
    let manager = manager(recorder().0);

    manager.start(&config).await.unwrap();

    assert_eq!(manager.get_status("stack"), LaunchProcessStatus::Running);
    manager.stop_all().await;
}
