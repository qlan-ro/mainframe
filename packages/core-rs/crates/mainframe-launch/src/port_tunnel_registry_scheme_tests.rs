//! A port tunnel keeps its dev server's scheme: an HTTPS origin is reached
//! over HTTPS, never silently over plain HTTP, and a start asking for the
//! other scheme than the running tunnel is refused rather than joined.

use std::sync::Arc;
use std::time::Duration;

use super::{PortTunnelRegistry, PortTunnelRequest, PortTunnelScope};
use crate::test_support::{spawn_args, spawn_count, write_counting_cloudflared};
use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::{TunnelConfig, TunnelManager};
use mainframe_types::events::OriginScheme;

fn registry_with(bin: String) -> Arc<PortTunnelRegistry> {
    let config = TunnelConfig {
        cloudflared_bin: bin,
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(60),
        start_timeout: Duration::from_millis(3_000),
        ..TunnelConfig::default()
    };
    Arc::new(PortTunnelRegistry::new(Arc::new(
        TunnelManager::with_config(None, config),
    )))
}

fn scope() -> PortTunnelScope {
    PortTunnelScope {
        project_id: "proj-1".to_string(),
        chat_id: "chat-1".to_string(),
    }
}

fn over(scheme: OriginScheme) -> PortTunnelRequest {
    PortTunnelRequest {
        consumer: Some("tab".to_string()),
        scheme,
    }
}

#[tokio::test]
async fn an_https_dev_server_is_tunnelled_over_https() {
    let dir = tempfile::tempdir().unwrap();
    let registry = registry_with(write_counting_cloudflared(dir.path()));

    registry
        .start_with(8443, scope(), over(OriginScheme::Https))
        .await
        .unwrap();

    assert_eq!(
        spawn_args(dir.path()),
        vec!["tunnel --url https://localhost:8443 --no-tls-verify".to_string()]
    );
    assert_eq!(registry.list()[0].scheme, OriginScheme::Https);
}

#[tokio::test]
async fn an_http_dev_server_keeps_its_plain_origin() {
    let dir = tempfile::tempdir().unwrap();
    let registry = registry_with(write_counting_cloudflared(dir.path()));

    registry.start(5173, scope()).await.unwrap();

    assert_eq!(
        spawn_args(dir.path()),
        vec!["tunnel --url http://localhost:5173".to_string()]
    );
    assert_eq!(registry.list()[0].scheme, OriginScheme::Http);
}

#[tokio::test]
async fn a_start_for_the_other_scheme_is_refused_not_joined() {
    let dir = tempfile::tempdir().unwrap();
    let registry = registry_with(write_counting_cloudflared(dir.path()));
    registry
        .start_with(8443, scope(), over(OriginScheme::Http))
        .await
        .unwrap();

    let refused = registry
        .start_with(8443, scope(), over(OriginScheme::Https))
        .await
        .unwrap_err();

    assert!(matches!(
        refused,
        TunnelStartError::SchemeMismatch {
            port: 8443,
            running: OriginScheme::Http,
            requested: OriginScheme::Https,
        }
    ));
    assert_eq!(
        refused.to_string(),
        "Port 8443 is already tunnelled over HTTP; stop that tunnel to open it over HTTPS"
    );
    assert_eq!(spawn_count(dir.path()), 1, "no second tunnel was spawned");
}

#[tokio::test]
async fn once_stopped_the_port_can_be_reopened_over_the_other_scheme() {
    let dir = tempfile::tempdir().unwrap();
    let registry = registry_with(write_counting_cloudflared(dir.path()));
    registry
        .start_with(8443, scope(), over(OriginScheme::Http))
        .await
        .unwrap();
    registry.stop(8443).await;

    registry
        .start_with(8443, scope(), over(OriginScheme::Https))
        .await
        .unwrap();

    assert_eq!(registry.list()[0].scheme, OriginScheme::Https);
}
