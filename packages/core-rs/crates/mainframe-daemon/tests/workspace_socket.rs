//! Boots the real daemon binary as a project workspace, whose gateway arrives on a Unix socket.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixStream;
use tokio::process::{Child, Command};

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn spawn_workspace(root: &Path) -> Child {
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = port.local_addr().unwrap().port();
    Command::new(env!("CARGO_BIN_EXE_mainframe-daemon"))
        .current_dir(root.join("data"))
        .env("HOME", root)
        .env("MAINFRAME_DATA_DIR", root.join("data"))
        .env("DAEMON_PORT", port.to_string())
        .env("MAINFRAME_WORKSPACE_ID", "workspace_1")
        .env("MAINFRAME_GATEWAY_KEY_FILE", root.join("run/gateway.key"))
        .env("MAINFRAME_GATEWAY_SOCKET", "../run/daemon.sock")
        // Skips the login-shell probe.
        .env("E2E_MODE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .unwrap()
}

/// The status line of the answer to one request on `socket`.
async fn ask(socket: &Path, request: &str) -> String {
    let mut stream = UnixStream::connect(socket).await.unwrap();
    let request = format!("{request}\r\nHost: localhost\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    stream.write_all(b"\r\n").await.unwrap();
    let mut answer = vec![0_u8; 4096];
    let length = stream.read(&mut answer).await.unwrap();
    let answer = String::from_utf8_lossy(&answer[..length]);
    answer.lines().next().unwrap().to_owned()
}

#[tokio::test]
async fn a_workspace_answers_its_gateway_on_the_socket_and_only_with_the_key() {
    let dir = tempfile::tempdir().unwrap();
    for name in ["data", "run"] {
        std::fs::create_dir(dir.path().join(name)).unwrap();
    }
    let run = dir.path().join("run");
    let mode = |path: &Path, mode| {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
    };
    mode(&run, 0o700);
    std::fs::write(run.join("gateway.key"), KEY).unwrap();
    mode(&run.join("gateway.key"), 0o600);

    let mut daemon = spawn_workspace(dir.path());
    let socket = run.join("daemon.sock");
    let up = poll_until(
        Duration::from_secs(30),
        Duration::from_millis(50),
        async || UnixStream::connect(&socket).await.is_ok(),
    );
    up.await.expect("the daemon must listen on its socket");
    let permissions = std::fs::metadata(&socket).unwrap().permissions();
    assert_eq!(permissions.mode() & 0o777, 0o600);

    let key = format!("\r\nX-Mainframe-Gateway-Key: {KEY}");
    let upgrade = "\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\
                   \r\nSec-WebSocket-Key: AQEBAQEBAQEBAQEBAQEBAQ==";
    for (path, extra, with_key, without) in [
        ("/api/projects", "", "200", "401"),
        ("/", upgrade, "101", "401"),
    ] {
        let request = format!("GET {path} HTTP/1.1{extra}");
        let refused = ask(&socket, &request).await;
        assert!(refused.contains(without), "{path}: {refused}");
        let answer = ask(&socket, &format!("{request}{key}")).await;
        assert!(answer.contains(with_key), "{path}: {answer}");
    }
    daemon.start_kill().unwrap();
}
