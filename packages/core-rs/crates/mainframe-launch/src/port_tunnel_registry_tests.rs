use std::future::Future;
use std::pin::{Pin, pin};
use std::sync::Arc;
use std::time::Duration;

use super::{
    MAX_PORT_TUNNEL_HOLDERS, PortTunnelRegistry, PortTunnelRelease, PortTunnelRequest,
    PortTunnelScope, port_tunnel_label,
};
use crate::test_support::{spawn_count, write_counting_cloudflared, write_slow_cloudflared};
use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::{TunnelConfig, TunnelManager};

#[path = "port_tunnel_registry_idle_tests.rs"]
mod idle;
#[path = "port_tunnel_registry_origin_tests.rs"]
mod origin;

fn tunnel_config(bin: String) -> TunnelConfig {
    TunnelConfig {
        cloudflared_bin: bin,
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(60),
        start_timeout: Duration::from_millis(3_000),
        ..TunnelConfig::default()
    }
}

fn registry_with(bin: String) -> (Arc<TunnelManager>, Arc<PortTunnelRegistry>) {
    let manager = Arc::new(TunnelManager::with_config(None, tunnel_config(bin)));
    let registry = Arc::new(PortTunnelRegistry::new(manager.clone()));
    (manager, registry)
}

/// Drives a start into its mid-start state and no further. `start` records the
/// entry and spawns cloudflared before its first suspension point, so one poll
/// is the whole precondition — waiting a fixed number of milliseconds instead
/// only bets on the scheduler, and reports a start that failed outright as an
/// empty registry rather than as its error.
async fn enter_mid_start<F: Future>(start: Pin<&mut F>)
where
    F::Output: std::fmt::Debug,
{
    tokio::select! {
        biased;
        outcome = start => panic!("the start resolved instead of staying mid-start: {outcome:?}"),
        () = std::future::ready(()) => {}
    }
}

fn scope(chat_id: &str) -> PortTunnelScope {
    PortTunnelScope {
        project_id: "proj-1".to_string(),
        chat_id: chat_id.to_string(),
    }
}

fn consumer(id: &str) -> PortTunnelRequest {
    PortTunnelRequest {
        consumer: Some(id.to_string()),
        ..PortTunnelRequest::default()
    }
}

#[tokio::test]
async fn an_entry_the_manager_lost_is_restarted_by_start_and_pruned_by_list() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_counting_cloudflared(dir.path()));

    let first = registry.start(5173, scope("chat-a")).await.unwrap();
    manager.stop(&port_tunnel_label(5173)).await; // behind the registry's back
    let second = registry.start(5173, scope("chat-a")).await.unwrap();

    assert_eq!(first, "https://abc-def1.trycloudflare.com");
    assert_eq!(second, "https://abc-def2.trycloudflare.com");
    assert_eq!(spawn_count(dir.path()), 2);

    manager.stop(&port_tunnel_label(5173)).await;
    assert_eq!(registry.list(), vec![]);
    assert_eq!(registry.entries_for_project("proj-1"), vec![]);
}

#[tokio::test]
async fn stopping_a_mid_start_tunnel_cancels_it_once_it_resolves() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_slow_cloudflared(dir.path()));

    let mut starting = pin!(registry.start(5173, scope("chat-a")));
    enter_mid_start(starting.as_mut()).await;
    registry.stop(5173).await;

    assert!(matches!(starting.await, Err(TunnelStartError::Cancelled)));
    assert_eq!(manager.get_url(&port_tunnel_label(5173)), None);
    assert_eq!(registry.list(), vec![]);
}

#[tokio::test]
async fn entries_for_project_reports_only_that_project_with_its_owning_chats() {
    let dir = tempfile::tempdir().unwrap();
    let (_manager, registry) = registry_with(write_counting_cloudflared(dir.path()));

    registry.start(5173, scope("chat-a")).await.unwrap();
    registry.start(5173, scope("chat-c")).await.unwrap();
    registry
        .start(
            5174,
            PortTunnelScope {
                project_id: "proj-2".to_string(),
                chat_id: "chat-b".to_string(),
            },
        )
        .await
        .unwrap();

    assert_eq!(
        registry.entries_for_project("proj-1"),
        vec![(5173, "chat-a".to_string()), (5173, "chat-c".to_string())]
    );
    assert_eq!(
        registry.entries_for_project("proj-2"),
        vec![(5174, "chat-b".to_string())]
    );
    assert_eq!(registry.entries_for_project("proj-3"), vec![]);
}

#[tokio::test]
async fn a_failed_start_leaves_no_entry_behind() {
    let dir = tempfile::tempdir().unwrap();
    let (_manager, registry) =
        registry_with(dir.path().join("missing-cloudflared").display().to_string());

    assert!(registry.start(5173, scope("chat-a")).await.is_err());
    assert_eq!(registry.list(), vec![]);
}

/// Opens port 5173 for consumer `a`, stops or releases it mid-start, and opens
/// it again for `b` while the first cloudflared is being stopped.
async fn reopen_during_teardown(stop: bool) -> [Result<String, TunnelStartError>; 2] {
    use crate::test_support::{recording_signal, write_ready_term_ignoring_cloudflared};
    let dir = tempfile::tempdir().unwrap();
    let mut manager = TunnelManager::with_config(
        None,
        TunnelConfig {
            stop_grace: Duration::from_millis(300),
            ..tunnel_config(write_ready_term_ignoring_cloudflared(dir.path()))
        },
    );
    let (signal, signals) = recording_signal();
    manager.set_signal(signal);
    let manager = Arc::new(manager);
    let registry = PortTunnelRegistry::new(manager.clone());
    let mut starting = pin!(registry.start_with(5173, scope("chat-a"), consumer("a")));
    enter_mid_start(starting.as_mut()).await;
    if stop {
        registry.stop(5173).await;
    } else {
        registry.release(5173, "a").await;
    }
    let second = async {
        mainframe_runtime::test_support::poll_until(
            Duration::from_secs(2),
            Duration::from_millis(5),
            async || !(signals.lock().unwrap().is_empty()),
        )
        .await
        .unwrap();
        registry
            .start_with(5173, scope("chat-b"), consumer("b"))
            .await
    };
    let (first, second) = tokio::join!(starting, second);
    let open = usize::from(second.is_ok());
    assert_eq!((manager.live_count(), registry.list().len()), (open, open));
    registry.stop(5173).await;
    [first, second]
}

#[tokio::test]
async fn reopening_during_the_teardown_opens_a_new_tunnel_unless_it_was_stopped() {
    let stopped = reopen_during_teardown(true).await;
    assert!(matches!(
        stopped,
        [
            Err(TunnelStartError::Cancelled),
            Err(TunnelStartError::Cancelled)
        ]
    ));

    let released = reopen_during_teardown(false).await;
    assert!(matches!(released, [Ok(_), Ok(_)]), "{released:?}");
}

#[tokio::test]
async fn a_start_whose_caller_stops_waiting_frees_the_port() {
    // An HTTP client that disconnects mid-start drops the route's future. The
    // port used to stay `Starting` forever: joiners hung and no later start
    // could spawn a tunnel for it.
    let dir = tempfile::tempdir().unwrap();
    let (_manager, registry) = registry_with(write_slow_cloudflared(dir.path()));

    let mut abandoned = Box::pin(registry.start(5173, scope("chat-a")));
    enter_mid_start(abandoned.as_mut()).await;
    let mut joined = Box::pin(registry.start(5173, scope("chat-b")));
    enter_mid_start(joined.as_mut()).await;
    drop(abandoned);

    let joined = tokio::time::timeout(Duration::from_secs(2), joined)
        .await
        .expect("a joiner of an abandoned start should not hang");
    assert!(matches!(joined, Err(TunnelStartError::Abandoned)));
    assert_eq!(registry.list(), vec![]);

    let url = tokio::time::timeout(
        Duration::from_secs(5),
        registry.start(5173, scope("chat-c")),
    )
    .await
    .expect("a fresh start should not join the abandoned one")
    .unwrap();
    assert_eq!(url, "https://abc-def.trycloudflare.com");
}

#[tokio::test]
async fn the_last_consumer_leaving_mid_start_cancels_it_unless_another_joins() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_slow_cloudflared(dir.path()));

    // Left mid-start by its only consumer: cancelled once it resolves.
    let start = registry.start_with(5173, scope("chat-a"), consumer("a"));
    let release = async {
        tokio::task::yield_now().await;
        registry.release(5173, "a").await
    };
    let (outcome, released) = tokio::join!(start, release);
    assert_eq!(released, PortTunnelRelease::Released { stopped: true });
    assert!(matches!(outcome, Err(TunnelStartError::Cancelled)));
    assert_eq!(manager.get_url(&port_tunnel_label(5173)), None);

    // Left mid-start, then joined by another consumer before it resolves: kept.
    let start = registry.start_with(5173, scope("chat-a"), consumer("a"));
    let leave_then_join = async {
        tokio::task::yield_now().await;
        registry.release(5173, "a").await;
        registry
            .start_with(5173, scope("chat-b"), consumer("b"))
            .await
    };
    let (first, joined) = tokio::join!(start, leave_then_join);
    let url = first.unwrap();
    assert_eq!(joined.unwrap(), url);
    assert_eq!(manager.get_url(&port_tunnel_label(5173)), Some(url));
}

#[tokio::test]
async fn a_tunnel_keeps_at_most_the_holder_limit() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_counting_cloudflared(dir.path()));
    for n in 0..MAX_PORT_TUNNEL_HOLDERS {
        registry
            .start_with(5173, scope("chat-a"), consumer(&format!("client:tab-{n}")))
            .await
            .unwrap();
    }

    let refused = registry
        .start_with(5173, scope("chat-a"), consumer("client:one-too-many"))
        .await
        .unwrap_err();

    assert!(matches!(
        refused,
        TunnelStartError::TooManyHolders { port: 5173 }
    ));
    // A holder that is already counted may still join again.
    registry
        .start_with(5173, scope("chat-a"), consumer("client:tab-0"))
        .await
        .unwrap();

    let not_held = [
        ("unknown consumer", registry.release(5173, "stranger").await),
        (
            "chat holding nothing",
            registry.release_chats(5173, &["chat-z".to_string()]).await,
        ),
        (
            "unopened port",
            registry.release(9999, "client:tab-0").await,
        ),
    ];
    for (name, released) in not_held {
        assert_eq!(released, PortTunnelRelease::NotHeld, "{name}");
    }
    assert!(manager.get_url(&port_tunnel_label(5173)).is_some());
}
