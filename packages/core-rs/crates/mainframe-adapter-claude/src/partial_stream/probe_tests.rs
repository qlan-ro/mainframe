//! The version-probe half of `partial_stream.rs`'s tests. Split out of
//! `tests.rs` — the probe tests need none of the accumulation-test fixtures
//! (`PartialRec`, `session()`, the event-shape builders), only `LogCapture` and
//! `cli_capabilities`.

use super::*;

// The `OnceCell` cache keyed by executable is process-global and
// shared across this whole test binary, so a probe result once cached for a
// given executable string would silently short-circuit a later test. Each
// probe test below uses its own executable string for that reason.
#[tokio::test]
async fn a_failed_probe_logs_its_downgrade() {
    let (subscriber, events) = mainframe_runtime::log_capture::LogCapture::install();
    let _guard = tracing::subscriber::set_default(subscriber);
    let executable = "mainframe-test-nonexistent-cli-a-failed-probe";

    let supported = cli_capabilities(executable, "").await;

    assert_eq!(supported, CliCapabilities::default());
    let captured = mainframe_runtime::log_capture::LogCapture::events_with_reason(&events);
    assert_eq!(
        captured,
        vec![(tracing::Level::WARN, executable.to_string())],
        "the downgrade must log a warning naming the executable"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn concurrent_callers_for_the_same_executable_share_one_probe() {
    let (subscriber, events) = mainframe_runtime::log_capture::LogCapture::install();
    let _guard = tracing::subscriber::set_default(subscriber);
    // A real process, so the second caller arrives while the first probe runs.
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("claude");
    mainframe_runtime::test_support::write_shell_script(&cli, "exit 1").unwrap();
    let executable = cli.to_str().unwrap();

    let (a, b) = tokio::join!(
        cli_capabilities(executable, ""),
        cli_capabilities(executable, ""),
    );

    assert_eq!([a, b], [CliCapabilities::default(); 2]);
    // Two independent probes would log two warnings; the shared `OnceCell`
    // must collapse them to exactly one.
    let captured = mainframe_runtime::log_capture::LogCapture::events_with_reason(&events);
    assert_eq!(captured.len(), 1, "expected one probe, got {captured:?}");
}

#[cfg(unix)]
#[tokio::test]
async fn a_failed_probe_is_repeated_and_a_successful_one_is_kept() {
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("claude");
    let version = dir.path().join("claude.version");
    mainframe_runtime::test_support::write_shell_script(&cli, r#"cat "$0.version""#).unwrap();
    let probe = || cli_capabilities(cli.to_str().unwrap(), "/usr/bin:/bin");
    let supported = CliCapabilities {
        partial_messages: true,
        prompt_snapshot: true,
        plan_ignores_bypass: true,
    };

    assert_eq!(probe().await, CliCapabilities::default());
    std::fs::write(&version, "2.1.346").unwrap();
    assert_eq!(probe().await, supported);
    std::fs::remove_file(&version).unwrap();
    assert_eq!(probe().await, supported);
}
