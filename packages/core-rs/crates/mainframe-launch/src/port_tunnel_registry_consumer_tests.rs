//! A port tunnel is shared by every consumer showing it: it survives any one
//! consumer leaving, stops when the last one leaves, and an explicit stop
//! still ends it for all of them.

use std::sync::Arc;
use std::time::Duration;

use super::{
    PortTunnelRegistry, PortTunnelRelease, PortTunnelRequest, PortTunnelScope, port_tunnel_label,
};
use crate::test_support::{write_counting_cloudflared, write_slow_cloudflared};
use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::{TunnelConfig, TunnelManager};

fn registry_with(bin: String) -> (Arc<TunnelManager>, Arc<PortTunnelRegistry>) {
    let config = TunnelConfig {
        cloudflared_bin: bin,
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(60),
        start_timeout: Duration::from_millis(3_000),
        ..TunnelConfig::default()
    };
    let manager = Arc::new(TunnelManager::with_config(None, config));
    let registry = Arc::new(PortTunnelRegistry::new(manager.clone()));
    (manager, registry)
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
async fn releasing_a_consumer_that_never_held_the_port_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_counting_cloudflared(dir.path()));
    let url = registry
        .start_with(5173, scope("chat-a"), consumer("a"))
        .await
        .unwrap();

    assert_eq!(
        registry.release(5173, "stranger").await,
        PortTunnelRelease::NotHeld
    );
    assert_eq!(
        registry.release(9999, "a").await,
        PortTunnelRelease::NotHeld
    );
    assert_eq!(manager.get_url(&port_tunnel_label(5173)), Some(url));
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
