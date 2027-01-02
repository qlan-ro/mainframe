//! `cloudflared` stand-ins and event recorders shared by this crate's tests.
//! `TunnelManager` and `PortTunnelRegistry` both drive real child processes, so
//! their tests need the same scripts.

use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mainframe_types::events::DaemonEvent;
use mainframe_types::launch::LaunchConfiguration;

use crate::tunnel_manager::{BroadcastFn, SignalFn, kill_signal};
use mainframe_runtime::process::Signal;

/// A broadcast sink that keeps every event for later assertions.
pub(crate) fn recorder() -> (BroadcastFn, Arc<Mutex<Vec<DaemonEvent>>>) {
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let f: BroadcastFn = Arc::new(move |ev| sink.lock().unwrap().push(ev));
    (f, events)
}

/// A localhost port nothing listens on. It lies below the ports a system hands out for port 0, so no other program is
/// given it before the launch takes it. Asked by connecting: a program that another test starts at that moment can
/// inherit a listener opened here, and would keep the port in use.
pub(crate) fn closed_port() -> i64 {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let first = std::process::id().wrapping_mul(61);
    loop {
        let offset = first.wrapping_add(NEXT.fetch_add(1, Ordering::Relaxed)) % 12_000;
        let port = 20_000 + u16::try_from(offset).unwrap();
        if std::net::TcpStream::connect(("localhost", port)).is_err() {
            return i64::from(port);
        }
    }
}

/// A launch config named `web` whose process listens on `port`.
pub(crate) fn web_server(port: i64) -> LaunchConfiguration {
    let script = format!(
        "import socket, time; server = socket.create_server(('127.0.0.1', {port})); time.sleep(100)"
    );
    LaunchConfiguration {
        source: None,
        name: "web".to_string(),
        runtime_executable: "/usr/bin/python3".to_string(),
        runtime_args: vec!["-c".to_string(), script],
        port: Some(port),
        url: None,
        preview: Some(true),
        env: None,
    }
}

/// Recorded `(pid, signal)` pairs, in delivery order.
pub(crate) type SignalLog = Arc<Mutex<Vec<(u32, Signal)>>>;

/// A [`SignalFn`] that records every signal, then really delivers it so the
/// child under test behaves as it would in production.
pub(crate) fn recording_signal() -> (SignalFn, SignalLog) {
    let log: SignalLog = Arc::new(Mutex::new(Vec::new()));
    let sink = log.clone();
    let deliver = kill_signal();
    let signal: SignalFn = Arc::new(move |pid, kind| {
        sink.lock().unwrap().push((pid, kind));
        deliver(pid, kind)
    });
    (signal, log)
}

pub(crate) fn write_script(dir: &Path, name: &str, body: &str) -> String {
    let script = dir.join(name);
    mainframe_runtime::test_support::write_shell_script(&script, body).unwrap();
    script.to_string_lossy().into_owned()
}

/// Prints the URL + the registration line, then sleeps so the child stays alive.
pub(crate) fn write_fake_cloudflared(dir: &Path) -> String {
    write_script(
        dir,
        "fake-cloudflared.sh",
        "echo 'https://abc-def.trycloudflare.com'\necho 'Registered tunnel connection'\nexec sleep 100\n",
    )
}

/// Keeps logging after registration, like the real binary (which dies on
/// SIGPIPE if the daemon stops reading its pipes).
pub(crate) fn write_chatty_cloudflared(dir: &Path) -> String {
    write_script(
        dir,
        "chatty-cloudflared.sh",
        "echo 'https://abc-def.trycloudflare.com'\necho 'Registered tunnel connection'\nwhile true; do echo 'INF heartbeat'; sleep 0.05; done\n",
    )
}

/// Only sleeps — never prints a URL, so the tunnel stays mid-start (in
/// `live`, not promoted into `tunnels`).
pub(crate) fn write_silent_cloudflared(dir: &Path) -> String {
    write_script(dir, "silent-cloudflared.sh", "exec sleep 100\n")
}

/// Ignores SIGTERM and never prints a URL: a mid-start tunnel only SIGKILL
/// stops. Creates `trapped` once the trap is installed (see [`wait_until_trapped`]).
pub(crate) fn write_term_ignoring_cloudflared(dir: &Path) -> String {
    write_script(
        dir,
        "term-ignoring-cloudflared.sh",
        &format!(
            "trap '' TERM\ntouch {}\nexec sleep 100\n",
            dir.join("trapped").to_string_lossy()
        ),
    )
}

/// Waits for a [`write_term_ignoring_cloudflared`] child to install its trap,
/// so a SIGTERM sent afterwards cannot kill it by default disposition.
pub(crate) async fn wait_until_trapped(dir: &Path) {
    let marker = dir.join("trapped");
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(20),
        Duration::from_millis(10),
        async || !(!marker.exists()),
    )
    .await
    .expect("the stand-in should install its TERM trap");
}

/// Becomes ready like [`write_fake_cloudflared`], but ignores SIGTERM.
pub(crate) fn write_ready_term_ignoring_cloudflared(dir: &Path) -> String {
    write_script(
        dir,
        "ready-term-ignoring-cloudflared.sh",
        "trap '' TERM\necho 'https://abc-def.trycloudflare.com'\necho 'Registered tunnel connection'\nexec sleep 100\n",
    )
}

/// Like [`write_fake_cloudflared`], but appends one line to `spawns.log` (its
/// arguments, see [`spawn_args`]) and mints a distinct URL per invocation, so
/// tests can count spawns and tell a reused tunnel from a respawned one.
pub(crate) fn write_counting_cloudflared(dir: &Path) -> String {
    let log = dir.join("spawns.log");
    write_script(
        dir,
        "counting-cloudflared.sh",
        &format!(
            "echo \"spawn $*\" >> {log}\nn=$(wc -l < {log} | tr -d ' ')\necho \"https://abc-def$n.trycloudflare.com\"\necho 'Registered tunnel connection'\nexec sleep 100\n",
            log = log.to_string_lossy()
        ),
    )
}

/// Like [`write_fake_cloudflared`], but stays quiet for 300ms first, leaving a
/// window in which the tunnel is genuinely mid-start.
pub(crate) fn write_slow_cloudflared(dir: &Path) -> String {
    write_script(
        dir,
        "slow-cloudflared.sh",
        "sleep 0.3\necho 'https://abc-def.trycloudflare.com'\necho 'Registered tunnel connection'\nexec sleep 100\n",
    )
}

/// Like [`write_fake_cloudflared`], but first names `metrics` as the address
/// of its counters, in the real binary's words.
pub(crate) fn write_metered_cloudflared(dir: &Path, metrics: &str) -> String {
    write_script(
        dir,
        "metered-cloudflared.sh",
        &format!(
            "echo 'INF Starting metrics server on {metrics}/metrics'\necho 'https://abc-def.trycloudflare.com'\necho 'Registered tunnel connection'\nexec sleep 100\n"
        ),
    )
}

/// The arguments of each [`write_counting_cloudflared`] spawn, in order.
pub(crate) fn spawn_args(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("spawns.log"))
        .map(|s| {
            s.lines()
                .map(|line| line.trim_start_matches("spawn").trim().to_string())
                .collect()
        })
        .unwrap_or_default()
}

/// Number of times a [`write_counting_cloudflared`] script has been spawned.
pub(crate) fn spawn_count(dir: &Path) -> usize {
    std::fs::read_to_string(dir.join("spawns.log"))
        .map(|s| s.lines().count())
        .unwrap_or(0)
}
