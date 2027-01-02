//! The named-tunnel routes report running and saved separately (#438): a
//! tunnel that starts while its config write fails says so, and a clear that
//! fails answers with an error. A stub `cloudflared` stands in for the real
//! one and a fake store for `config.json`; no real tunnel or config is touched.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::http::StatusCode;
use mainframe_launch::{TunnelConfig, TunnelManager};
use mainframe_runtime::config::{ConfigError, PartialMainframeConfig};
use serde_json::{Value, json};

use super::store::{StoredTunnel, TunnelConfigStore};
use super::*;

#[path = "tunnel_boot_tests.rs"]
mod boot_tests;
#[path = "tunnel_caller_gone_tests.rs"]
mod caller_gone_tests;

/// A config write that fails the way a full or read-only disk does.
fn io_error(message: &str) -> ConfigError {
    ConfigError::Io(std::io::Error::other(message.to_string()))
}

/// A `config.json` in memory. `disable` is one write, like the real store's:
/// when it fails, nothing changes.
#[derive(Default)]
pub(super) struct FakeStore {
    save_error: Option<&'static str>,
    disable_error: Option<&'static str>,
    stored: Mutex<StoredTunnel>,
    pub(super) saved: Mutex<Vec<PartialMainframeConfig>>,
}

impl FakeStore {
    pub(super) fn holding_named_tunnel() -> Self {
        Self {
            stored: Mutex::new(StoredTunnel {
                enabled: true,
                token: Some("t0k3n".to_string()),
                url: Some("https://tunnel.example.com".to_string()),
            }),
            ..Self::default()
        }
    }

    pub(super) fn stored(&self) -> StoredTunnel {
        self.stored.lock().unwrap().clone()
    }
}

impl TunnelConfigStore for FakeStore {
    async fn load(&self) -> Result<StoredTunnel, ConfigError> {
        Ok(self.stored())
    }

    async fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError> {
        self.saved.lock().unwrap().push(partial);
        self.save_error.map_or(Ok(()), |error| Err(io_error(error)))
    }

    async fn disable(&self, clear_credentials: bool) -> Result<(), ConfigError> {
        if let Some(error) = self.disable_error {
            return Err(io_error(error));
        }
        let mut stored = self.stored.lock().unwrap();
        stored.enabled = false;
        if clear_credentials {
            stored.token = None;
            stored.url = None;
        }
        Ok(())
    }
}

/// A ctx on a real port whose tunnel manager runs a stub that registers a
/// named tunnel at once, with DNS that resolves at once.
pub(super) fn ctx_with_stub(dir: &std::path::Path) -> Arc<AppCtx> {
    ctx_running(
        dir,
        "#!/bin/sh\necho 'Registered tunnel connection'\nexec sleep 100\n",
    )
}

pub(super) fn ctx_running(dir: &std::path::Path, stub: &str) -> Arc<AppCtx> {
    let script = dir.join("named-cloudflared.sh");
    mainframe_runtime::test_support::write_shell_script(&script, stub).unwrap();
    let manager = TunnelManager::with_config(
        None,
        TunnelConfig {
            cloudflared_bin: script.to_string_lossy().into_owned(),
            start_timeout: Duration::from_millis(3_000),
            ..TunnelConfig::default()
        },
    )
    .with_dns_lookup(Arc::new(|_| Box::pin(async { true })));
    let mut ctx = AppCtx::test_ctx();
    let inner = Arc::get_mut(&mut ctx).unwrap();
    inner.core.port = 3210;
    inner.infra.tunnel_manager = Arc::new(manager);
    ctx
}

pub(super) async fn body_of(response: Response) -> (StatusCode, Value) {
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

const NAMED: &str = r#"{"token":"t0k3n","url":"https://tunnel.example.com"}"#;

#[tokio::test]
async fn a_tunnel_that_starts_but_cannot_be_saved_says_so() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_with_stub(dir.path());
    let store = FakeStore {
        save_error: Some("disk full"),
        ..FakeStore::default()
    };

    let (status, body) =
        body_of(start_with(&ctx, Some(serde_json::from_str(NAMED).unwrap()), &store).await).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["data"],
        json!({
            "url": "https://tunnel.example.com",
            "saved": false,
            "saveError": "config I/O error: disk full",
        })
    );
    // Running, not saved: the tunnel is up, and its credentials were offered.
    assert_eq!(
        ctx.infra.tunnel_manager.get_url("daemon").as_deref(),
        Some("https://tunnel.example.com")
    );
    {
        let saved = store.saved.lock().unwrap();
        assert_eq!(saved[0].tunnel_token.as_deref(), Some("t0k3n"));
        assert_eq!(
            saved[0].tunnel_url.as_deref(),
            Some("https://tunnel.example.com")
        );
    }
    ctx.infra.tunnel_manager.stop_all().await;
}

#[tokio::test]
async fn a_saved_start_reports_saved() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_with_stub(dir.path());
    let store = FakeStore::default();

    let (status, body) =
        body_of(start_with(&ctx, Some(serde_json::from_str(NAMED).unwrap()), &store).await).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["data"],
        json!({ "url": "https://tunnel.example.com", "saved": true })
    );
    ctx.infra.tunnel_manager.stop_all().await;
}

#[tokio::test]
async fn a_clear_that_fails_answers_with_an_error_and_changes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_with_stub(dir.path());
    let store = FakeStore {
        disable_error: Some("read-only file system"),
        ..FakeStore::holding_named_tunnel()
    };

    let (status, body) =
        body_of(stop_with(&ctx, Some(json!({ "clearConfig": true })), &store).await).await;

    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(
        body["error"],
        "The tunnel stopped, but its saved configuration could not be cleared and was kept, so the tunnel will start again with the worker: config I/O error: read-only file system"
    );
    // Restart: the persisted settings still enable the named tunnel with its
    // credentials, never a quick tunnel without them.
    assert_eq!(store.stored(), FakeStore::holding_named_tunnel().stored());
    // Reopening Settings shows the config the failure kept on screen.
    let (status, config) = body_of(get_config_with(&store).await).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        config["data"],
        json!({ "hasToken": true, "url": "https://tunnel.example.com" })
    );
}

#[tokio::test]
async fn a_failed_clear_of_a_tunnel_saved_as_off_says_it_stays_off() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_with_stub(dir.path());
    let saved_off = FakeStore::holding_named_tunnel().stored();
    let store = FakeStore {
        disable_error: Some("read-only file system"),
        stored: Mutex::new(StoredTunnel {
            enabled: false,
            ..saved_off
        }),
        ..FakeStore::default()
    };

    let (status, body) =
        body_of(stop_with(&ctx, Some(json!({ "clearConfig": true })), &store).await).await;

    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(
        body["error"],
        "The tunnel stopped, but its saved configuration could not be cleared and was kept; the tunnel stays off when the worker starts: config I/O error: read-only file system"
    );
}

#[tokio::test]
async fn a_clear_that_succeeds_disables_and_forgets_in_one_write() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_with_stub(dir.path());
    let store = FakeStore::holding_named_tunnel();

    let (status, body) =
        body_of(stop_with(&ctx, Some(json!({ "clearConfig": true })), &store).await).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"], json!({ "saved": true }));
    assert_eq!(store.stored(), StoredTunnel::default());
    assert!(
        store.saved.lock().unwrap().is_empty(),
        "no separate flag write"
    );
    let (_, config) = body_of(get_config_with(&store).await).await;
    assert_eq!(config["data"], json!({ "hasToken": false, "url": null }));
}

#[tokio::test]
async fn a_stop_whose_disabled_flag_cannot_be_saved_says_so() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_with_stub(dir.path());
    let store = FakeStore {
        disable_error: Some("disk full"),
        ..FakeStore::holding_named_tunnel()
    };

    let (status, body) = body_of(stop_with(&ctx, None, &store).await).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["data"],
        json!({ "saved": false, "saveError": "config I/O error: disk full" })
    );
    assert!(
        store.stored().enabled,
        "the flag write failed, so it is unchanged"
    );
}

#[test]
fn start_body_validation() {
    assert_eq!(parse_start_body(&json!({})).unwrap(), (None, None));
    assert_eq!(
        parse_start_body(&json!({ "token": "t", "url": "https://x.com" })).unwrap(),
        (Some("t".to_string()), Some("https://x.com".to_string()))
    );
    assert_eq!(
        parse_start_body(&json!({ "token": "" }))
            .unwrap_err()
            .to_string(),
        "Invalid token"
    );
    assert_eq!(
        parse_start_body(&json!({ "url": "not-a-url" }))
            .unwrap_err()
            .to_string(),
        "Invalid url"
    );
}

#[test]
fn flag_validation() {
    let clear = |body| parse_flag(&body, "clearConfig", "Invalid clearConfig");
    assert!(!clear(json!({})).unwrap());
    assert!(clear(json!({ "clearConfig": true })).unwrap());
    let error = clear(json!({ "clearConfig": "yes" })).unwrap_err();
    assert_eq!(error.to_string(), "Invalid clearConfig");
}
