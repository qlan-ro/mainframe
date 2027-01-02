//! The tunnel a daemon opens at its start, when the network is not there yet.

use std::path::Path;

use mainframe_runtime::config::MainframeConfig;
use mainframe_runtime::test_support::poll_until;

use super::*;
use crate::bootstrap::boot_tunnel::open;

const WAIT: Duration = Duration::from_millis(10);
const LIMIT: Duration = Duration::from_secs(10);

/// A ctx whose `cloudflared` gives up at once until `dir/online` exists.
fn offline_ctx(dir: &Path) -> Arc<AppCtx> {
    let dir_name = dir.display();
    let script = format!(
        "#!/bin/sh\necho try >> '{dir_name}/tries'\n[ -e '{dir_name}/online' ] || exit 1\necho 'Registered tunnel connection'\nexec sleep 100\n"
    );
    ctx_running(dir, &script)
}

fn named_tunnel() -> MainframeConfig {
    MainframeConfig {
        port: 3210,
        data_dir: String::new(),
        tunnel: Some(true),
        tunnel_url: Some("https://tunnel.example.com".to_string()),
        tunnel_token: Some("t0k3n".to_string()),
        auth_secret: None,
    }
}

async fn tried(dir: &Path, times: usize) {
    let count = async || {
        let tries = std::fs::read_to_string(dir.join("tries"));
        tries.unwrap_or_default().lines().count() >= times
    };
    poll_until(LIMIT, WAIT, count).await.expect("another try");
}

#[tokio::test]
async fn a_tunnel_opens_by_itself_once_the_network_is_there() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = offline_ctx(dir.path());
    let config = named_tunnel();
    let network = async {
        tried(dir.path(), 2).await;
        std::fs::write(dir.path().join("online"), "").unwrap();
    };
    tokio::time::timeout(LIMIT, async {
        tokio::join!(open(&ctx, &config, WAIT), network)
    })
    .await
    .expect("the tunnel opens");

    assert_eq!(
        ctx.tunnel_url().as_deref(),
        Some("https://tunnel.example.com")
    );
    ctx.infra.tunnel_manager.stop_all().await;
}

#[tokio::test]
async fn a_stop_ends_the_tries() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = offline_ctx(dir.path());
    let config = named_tunnel();
    let store = FakeStore::holding_named_tunnel();
    let stop = async {
        tried(dir.path(), 2).await;
        stop_with(&ctx, None, &store).await
    };
    tokio::time::timeout(LIMIT, async {
        tokio::join!(open(&ctx, &config, WAIT), stop)
    })
    .await
    .expect("no more tries");
    assert_eq!(ctx.infra.tunnel_manager.get_url("daemon"), None);
}

#[tokio::test]
async fn the_status_says_that_the_tunnel_waits_to_try_again_until_someone_stops_it() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = offline_ctx(dir.path());
    let store = FakeStore::holding_named_tunnel();
    let waiting = async || body_of(get_status(State(ctx.clone())).await).await.1["data"].clone();
    assert_eq!(waiting().await["waiting"], false);

    let config = named_tunnel();
    let person = async {
        tried(dir.path(), 1).await;
        let status = waiting().await;
        assert_eq!(status["running"], false);
        assert_eq!(status["waiting"], true);
        stop_with(&ctx, None, &store).await;
        assert_eq!(waiting().await["waiting"], false);
    };
    tokio::select! {
        () = open(&ctx, &config, LIMIT) => panic!("the boot gave up"),
        () = person => {}
    }
}

#[tokio::test]
async fn a_tunnel_that_opened_or_never_can_is_not_waiting() {
    for online in [true, false] {
        let dir = tempfile::tempdir().unwrap();
        let ctx = offline_ctx(dir.path());
        if online {
            std::fs::write(dir.path().join("online"), "").unwrap();
        } else {
            std::fs::remove_file(dir.path().join("named-cloudflared.sh")).unwrap();
        }
        let config = named_tunnel();
        let boot = open(&ctx, &config, WAIT);
        tokio::time::timeout(LIMIT, boot).await.expect("one try");
        let (_, status) = body_of(get_status(State(ctx.clone())).await).await;
        assert_eq!(status["data"]["running"], online);
        assert_eq!(status["data"]["waiting"], false);
        ctx.infra.tunnel_manager.stop_all().await;
    }
}
