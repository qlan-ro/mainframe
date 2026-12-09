//! Every holder of a port tunnel keeps its own chat scope (#438): tearing
//! down one worktree releases only that worktree's holders, a tunnel another
//! scope still holds stays up, and an explicit stop still ends it for all.

use std::sync::Arc;
use std::time::Duration;

use super::{
    MAX_PORT_TUNNEL_HOLDERS, PortTunnelRegistry, PortTunnelRelease, PortTunnelRequest,
    PortTunnelScope, port_tunnel_label,
};
use crate::test_support::write_counting_cloudflared;
use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::{TunnelConfig, TunnelManager};

fn registry_with(bin: String) -> (Arc<TunnelManager>, PortTunnelRegistry) {
    let config = TunnelConfig {
        cloudflared_bin: bin,
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(60),
        start_timeout: Duration::from_millis(3_000),
        ..TunnelConfig::default()
    };
    let manager = Arc::new(TunnelManager::with_config(None, config));
    let registry = PortTunnelRegistry::new(manager.clone());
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

fn chats(ids: &[&str]) -> Vec<String> {
    ids.iter().map(|id| (*id).to_string()).collect()
}

#[tokio::test]
async fn releasing_a_scope_that_holds_nothing_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let (manager, registry) = registry_with(write_counting_cloudflared(dir.path()));
    registry.start(5173, scope("chat-a")).await.unwrap();

    let released = registry.release_chats(5173, &chats(&["chat-z"])).await;

    assert_eq!(released, PortTunnelRelease::NotHeld);
    assert!(manager.get_url(&port_tunnel_label(5173)).is_some());
}

#[tokio::test]
async fn a_tunnel_keeps_at_most_the_holder_limit() {
    let dir = tempfile::tempdir().unwrap();
    let (_manager, registry) = registry_with(write_counting_cloudflared(dir.path()));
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
}
