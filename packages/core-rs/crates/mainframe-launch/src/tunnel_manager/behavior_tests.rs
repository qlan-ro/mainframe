use super::*;
use crate::test_support::write_script;
#[test]
fn cloudflared_command_carries_the_resolved_path() {
    let cmd = build_cloudflared_command(
        "cloudflared",
        &["tunnel".to_string()],
        Some("/opt/homebrew/bin:/usr/bin"),
    );
    let path = cmd
        .as_std()
        .get_envs()
        .find(|(k, _)| *k == std::ffi::OsStr::new("PATH"))
        .and_then(|(_, v)| v)
        .map(|v| v.to_string_lossy().into_owned());
    assert_eq!(path.as_deref(), Some("/opt/homebrew/bin:/usr/bin"));
}
#[test]
fn parse_url_takes_only_a_trycloudflare_url() {
    // Real cloudflared logs other https links before the tunnel URL.
    let cases = [
        (
            "log line",
            "2024-01-01T00:00:00Z INF | Your quick Tunnel has been created! Visit it at:  https://abc-def-ghi.trycloudflare.com",
            Some("https://abc-def-ghi.trycloudflare.com"),
        ),
        ("other domain", "https://example.cloudflare.com", None),
        ("plain http", "http://abc-def.trycloudflare.com", None),
    ];
    for (name, line, expected) in cases {
        assert_eq!(
            TunnelManager::parse_url(line).as_deref(),
            expected,
            "{name}"
        );
    }
}
#[tokio::test]
async fn verify_is_true_only_for_a_ready_tunnel_with_a_200_ok_health_response() {
    let ok = serve_canned("200 OK", "{\"status\":\"ok\"}").await;
    let bad_gateway = serve_canned("502 Bad Gateway", "Bad Gateway").await;
    let not_ok = serve_canned("200 OK", "{\"status\":\"error\"}").await;
    let cases = [
        ("200 ok", ok.as_str(), true, true),
        ("not ready", ok.as_str(), false, false),
        ("502", bad_gateway.as_str(), true, false),
        ("body status not ok", not_ok.as_str(), true, false),
        ("nothing listening", "http://127.0.0.1:1", true, false),
    ];
    for (name, base, ready, expected) in cases {
        let manager = TunnelManager::new(None);
        insert_ready(&manager, "daemon", base);
        manager.tunnels.get_mut("daemon").unwrap().ready = ready;
        assert_eq!(manager.verify("daemon").await, expected, "{name}");
    }
    assert!(
        !TunnelManager::new(None).verify("daemon").await,
        "no tunnel"
    );
}
#[tokio::test]
async fn verify_caches_a_result_for_the_ttl_only() {
    let ok = serve_canned("200 OK", "{\"status\":\"ok\"}").await;
    let manager = TunnelManager::new(None);
    insert_ready(&manager, "daemon", &ok);
    assert!(manager.verify("daemon").await);
    insert_ready(&manager, "daemon", "http://127.0.0.1:1");
    assert!(manager.verify("daemon").await, "within the ttl");
    manager.verified_at.get_mut("daemon").unwrap().checked_at -= manager.config.verify_cache_ttl;
    assert!(!manager.verify("daemon").await, "after the ttl");
}
#[test]
fn records_a_tunnel_by_its_start_time_and_skips_one_without_a_pid() {
    let mut child = std::process::Command::new("sleep")
        .arg("5")
        .spawn()
        .unwrap();
    let entry = tunnel_record_entry("cloudflared", Some(child.id()), "preview:Dev");
    let live = identity::inspect(child.id()).unwrap().unwrap();
    child.kill().unwrap();
    child.wait().unwrap();
    assert_eq!(entry.map(|e| e.started), Some(live.identity.started));
    assert!(tunnel_record_entry("cloudflared", None, "preview:Dev").is_none());
}
#[tokio::test]
async fn tunnel_survives_continued_child_logging_after_start_resolves() {
    let dir = tempfile::tempdir().unwrap();
    let bin = write_chatty_cloudflared(dir.path());
    let (broadcast, events) = recorder();
    let config = TunnelConfig {
        cloudflared_bin: bin,
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(100),
        ..TunnelConfig::default()
    };
    let manager = TunnelManager::with_config(Some(broadcast), config);

    let url = manager.start(3000, "daemon", None).await.unwrap();
    assert_eq!(url, "https://abc-def.trycloudflare.com");

    // Long enough for several post-ready log writes: with the pipes closed
    // the child dies on SIGPIPE and the exit watcher removes the tunnel.
    // Let the cloudflared stand-in write to its pipes and expose SIGPIPE.
    sleep(Duration::from_millis(400)).await;
    assert_eq!(
        manager.get_url("daemon").as_deref(),
        Some("https://abc-def.trycloudflare.com")
    );
    assert_eq!(stopped_labels(&events), Vec::<String>::new());
    manager.stop("daemon").await;
}
#[tokio::test]
async fn start_resolves_with_url_when_dns_never_resolves() {
    let dir = tempfile::tempdir().unwrap();
    let bin = write_fake_cloudflared(dir.path());
    let (broadcast, events) = recorder();
    let config = TunnelConfig {
        cloudflared_bin: bin,
        start_timeout: Duration::from_secs(20),
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(150),
        ..TunnelConfig::default()
    };
    let manager = TunnelManager::with_config(Some(broadcast), config);

    let url = manager.start(3000, "daemon", None).await.unwrap();
    assert_eq!(url, "https://abc-def.trycloudflare.com");

    // A dns_verified{dnsVerified:false} status was broadcast (grace path).
    {
        let evs = events.lock().unwrap();
        assert!(evs.iter().any(|e| matches!(
            e,
            DaemonEvent::TunnelStatus {
                state: TunnelState::DnsVerified,
                dns_verified: Some(false),
                ..
            }
        )));
    }

    // Tunnel is registered and marked ready; clean up the sleeping child.
    assert_eq!(
        manager.get_url("daemon").as_deref(),
        Some("https://abc-def.trycloudflare.com")
    );
    manager.stop("unknown").await;
    manager.stop("daemon").await;
    // stop() reports the tunnel it stopped; the exit watcher stays quiet.
    // Let the stopped cloudflared stand-in's exit watcher attempt a duplicate event.
    sleep(Duration::from_millis(50)).await;
    assert_eq!(stopped_labels(&events), ["daemon"]);
}
#[tokio::test]
async fn cloudflared_gets_the_token_where_other_users_cannot_read_it() {
    let dir = tempfile::tempdir().unwrap();
    let seen = dir.path().join("seen");
    let script = format!(
        "#!/bin/sh\necho \"$* | $TUNNEL_TOKEN\" > '{}'\necho 'Registered tunnel connection'\nsleep 100\n",
        seen.display()
    );
    let config = TunnelConfig {
        cloudflared_bin: write_script(dir.path(), "named-cloudflared.sh", &script),
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(100),
        ..TunnelConfig::default()
    };
    let manager = TunnelManager::with_config(None, config);
    let options = TunnelStartOptions {
        token: Some("made-up-token".into()),
        url: Some("https://studio.example.test".into()),
        ..TunnelStartOptions::default()
    };
    manager.start(3000, "daemon", Some(options)).await.unwrap();
    let seen = std::fs::read_to_string(seen).unwrap();
    assert_eq!(seen.trim(), "tunnel run | made-up-token");
    manager.stop("daemon").await;
}
#[tokio::test]
async fn a_non_utf8_log_line_does_not_stop_the_output_reader() {
    // `Lines` gave up on a stream at its first non-UTF-8 byte, so the URL that
    // followed was never seen and the closed pipe would SIGPIPE cloudflared.
    let dir = tempfile::tempdir().unwrap();
    let bin = dir.path().join("binary-noise-cloudflared.sh");
    mainframe_runtime::test_support::write_shell_script(
        &bin,
        "printf 'INF \\377\\376 noise\\n'\necho 'https://abc-def.trycloudflare.com'\necho 'Registered tunnel connection'\nexec sleep 100\n",
    )
    .unwrap();
    let config = TunnelConfig {
        cloudflared_bin: bin.to_string_lossy().into_owned(),
        start_timeout: Duration::from_secs(20),
        dns_poll: Duration::from_millis(20),
        dns_timeout: Duration::from_millis(60),
        ..TunnelConfig::default()
    };
    let manager = TunnelManager::with_config(None, config);

    let url = manager.start(3000, "daemon", None).await.unwrap();
    assert_eq!(url, "https://abc-def.trycloudflare.com");
    manager.stop("daemon").await;
}
