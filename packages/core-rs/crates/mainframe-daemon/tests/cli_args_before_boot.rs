//! Help, version and unknown arguments must exit before the daemon touches its
//! data directory or port. Every run gets a temp `HOME` and data dir, and a
//! `DAEMON_PORT` this test holds, so even a daemon that boots by mistake
//! cannot reach live data or a live port.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::io::Read;
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::{Output, Stdio};
use std::time::Duration;

use tokio::process::Command;

const EXIT_TIMEOUT: Duration = Duration::from_secs(10);

struct Run {
    output: Output,
    home_entries: usize,
    data_entries: usize,
}

fn entries(dir: &Path) -> usize {
    std::fs::read_dir(dir).unwrap().count()
}

fn assert_port_still_held(listener: &TcpListener) {
    let port = listener.local_addr().unwrap().port();
    let _client = TcpStream::connect(("127.0.0.1", port)).unwrap();
    listener.set_nonblocking(false).unwrap();
    let (mut accepted, _) = listener.accept().unwrap();
    accepted
        .set_read_timeout(Some(Duration::from_millis(50)))
        .unwrap();
    let _ = accepted.read(&mut [0; 1]);
}

async fn run(arg: &str) -> Run {
    let home = tempfile::tempdir().unwrap();
    let data_dir = tempfile::tempdir().unwrap();
    let held_port = TcpListener::bind("127.0.0.1:0").unwrap();
    let child = Command::new(env!("CARGO_BIN_EXE_mainframe-daemon"))
        .arg(arg)
        .env("HOME", home.path())
        .env("MAINFRAME_DATA_DIR", data_dir.path())
        .env(
            "DAEMON_PORT",
            held_port.local_addr().unwrap().port().to_string(),
        )
        .env("E2E_MODE", "1")
        .env_remove("TUNNEL")
        .env_remove("TUNNEL_TOKEN")
        .env_remove("TUNNEL_URL")
        .env_remove("AUTH_TOKEN_SECRET")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let output = tokio::time::timeout(EXIT_TIMEOUT, child.wait_with_output())
        .await
        .unwrap_or_else(|_| panic!("`{arg}` did not exit; the daemon booted"))
        .unwrap();
    assert_port_still_held(&held_port);
    Run {
        output,
        home_entries: entries(home.path()),
        data_entries: entries(data_dir.path()),
    }
}

fn stdout(run: &Run) -> String {
    String::from_utf8_lossy(&run.output.stdout).into_owned()
}

fn stderr(run: &Run) -> String {
    String::from_utf8_lossy(&run.output.stderr).into_owned()
}

fn assert_untouched(run: &Run) {
    assert_eq!(
        run.home_entries,
        0,
        "HOME was written; stderr: {}",
        stderr(run)
    );
    assert_eq!(
        run.data_entries,
        0,
        "data dir was written; stderr: {}",
        stderr(run)
    );
}

#[tokio::test]
async fn help_prints_usage_and_exits_before_boot() {
    for flag in ["--help", "-h"] {
        let run = run(flag).await;
        assert!(
            run.output.status.success(),
            "{flag}: {:?}",
            run.output.status
        );
        let usage = stdout(&run);
        for expected in [
            "Usage:",
            "MAINFRAME_DATA_DIR",
            "DAEMON_PORT",
            "--shell-env-resolved",
        ] {
            assert!(
                usage.contains(expected),
                "{flag} usage lacks {expected}: {usage}"
            );
        }
        assert_untouched(&run);
    }
}

#[tokio::test]
async fn version_prints_and_exits_before_boot() {
    let run = run("--version").await;
    assert!(run.output.status.success(), "{:?}", run.output.status);
    assert!(stdout(&run).starts_with("mainframe "), "{}", stdout(&run));
    assert_untouched(&run);
}

#[tokio::test]
async fn unknown_flag_fails_before_boot() {
    let run = run("--bogus").await;
    assert!(!run.output.status.success(), "{:?}", run.output.status);
    let message = stderr(&run);
    assert!(message.contains("--bogus"), "{message}");
    assert!(message.contains("--help"), "{message}");
    assert_untouched(&run);
}
