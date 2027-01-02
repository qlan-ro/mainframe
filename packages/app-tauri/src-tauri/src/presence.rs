//! Native OS-idle presence reporter. Mirrors packages/app-electron/src/main/idle-reporter.ts
//! (30s poll, 5-min idle threshold, 4-min keepalive, POST /api/device/activity).
//! Plan 3, decision 4.

use std::sync::Arc;
use std::time::Duration;

use crate::sidecar::DaemonHandle;

pub mod remote;
use remote::{Followed, RemoteReports};

// ── Per-platform idle reader ──────────────────────────────────────────────────

#[cfg(target_os = "macos")]
#[path = "presence/idle_macos.rs"]
mod idle;
#[cfg(not(target_os = "macos"))]
#[path = "presence/idle_stub.rs"]
mod idle;

// ── Constants (mirrors idle-reporter.ts exactly) ─────────────────────────────

pub const POLL_INTERVAL_MS: u64 = 30_000;
/// The wait after a failed report. A daemon still starting would alert the phone until it hears one.
const RETRY_INTERVAL_MS: u64 = 5_000;
pub const IDLE_THRESHOLD_S: f64 = 5.0 * 60.0; // 300 s
pub const KEEPALIVE_INTERVAL_MS: u128 = 4 * 60 * 1_000; // 240 000 ms

// ── Presence state ────────────────────────────────────────────────────────────

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Presence {
    Active,
    Idle,
}

impl Presence {
    pub fn as_str(self) -> &'static str {
        match self {
            Presence::Active => "active",
            Presence::Idle => "idle",
        }
    }
}

// ── Pure classification (unit-testable, no OS calls) ─────────────────────────

/// Decide presence state from raw idle seconds.
/// Mirrors the idle-reporter.ts `isIdle` check.
pub fn classify(idle_seconds: f64) -> Presence {
    if idle_seconds >= IDLE_THRESHOLD_S {
        Presence::Idle
    } else {
        Presence::Active
    }
}

/// Decide whether to POST based on state transitions and keepalive timing.
/// `elapsed_ms` = milliseconds since the last successful POST.
pub fn should_post(prev: Presence, next: Presence, elapsed_ms: u128) -> bool {
    next != prev || (next == Presence::Active && elapsed_ms >= KEEPALIVE_INTERVAL_MS)
}

/// What a daemon last heard. A failed report leaves it as it was, so it stays due.
#[derive(Default)]
struct Reported(Option<(Presence, std::time::Instant)>);

impl Reported {
    /// Reports `next` when it is due. True once the daemon knows it.
    fn report(
        &mut self,
        next: Presence,
        post: impl FnOnce(Presence) -> Result<(), String>,
    ) -> bool {
        let due = self
            .0
            .is_none_or(|(prev, at)| should_post(prev, next, at.elapsed().as_millis()));
        if !due {
            return true;
        }
        let state = next.as_str();
        match post(next) {
            Ok(()) => {
                tracing::debug!(state, "presence report sent");
                self.0 = Some((next, std::time::Instant::now()));
                true
            }
            Err(error) => {
                tracing::warn!(%error, state, "presence report failed; it is sent again");
                false
            }
        }
    }
}

// ── Public surface ────────────────────────────────────────────────────────────

pub fn system_idle_seconds() -> f64 {
    idle::system_idle_seconds()
}

// ── Reporter thread ───────────────────────────────────────────────────────────

pub fn post_state_sync(daemon_port: u16, state: Presence) -> Result<(), String> {
    if !crate::DAEMON.answers_on(daemon_port) {
        return Err("this app's daemon does not answer".into());
    }
    let base_url = format!("http://127.0.0.1:{daemon_port}");
    post(&base_url, None, Duration::from_millis(1_500), state)
}

fn post(
    base_url: &str,
    token: Option<&str>,
    timeout: Duration,
    state: Presence,
) -> Result<(), String> {
    let body = serde_json::json!({ "state": state.as_str() }).to_string();
    let mut config = ureq::Agent::config_builder()
        .max_redirects(0)
        .timeout_global(Some(timeout));
    if base_url.starts_with("http:") {
        // Plain HTTP stays on this computer, and a proxy would see the token.
        config = config.proxy(None);
    }
    let agent = config.build().new_agent();
    let mut request = agent
        .post(format!("{base_url}/api/device/activity"))
        .header("Content-Type", "application/json");
    if let Some(token) = token {
        request = request.header("Authorization", format!("Bearer {token}"));
    }
    request
        .send(body.as_str())
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Spawn a background thread that tells this computer's daemon, and the paired one the
/// window works with, whether someone is here: on start, on every change (active ↔ idle),
/// and every 4 min while still active. It looks every 30 s, sooner while the report to
/// this computer's daemon has not arrived, and at once when the window changes daemons.
pub fn start_presence_reporter(daemon_port: u16, followed: Arc<Followed>) {
    std::thread::spawn(move || {
        let mut reported = Reported::default();
        let mut pid = None;
        let mut paired = RemoteReports::default();

        // Give the daemon and initial paint a moment before initializing the HTTP client.
        std::thread::sleep(std::time::Duration::from_secs(1));

        loop {
            let running = crate::DAEMON.get().and_then(DaemonHandle::pid);
            if std::mem::replace(&mut pid, running) != running {
                // A daemon that was started again has heard nothing yet.
                reported = Reported::default();
            }
            let state = classify(system_idle_seconds());
            let arrived = reported.report(state, |state| post_state_sync(daemon_port, state));
            let current = followed.current();
            paired.report(current.clone(), state, |daemon, state| {
                followed.post(daemon, state)
            });
            let wait = if arrived {
                POLL_INTERVAL_MS
            } else {
                RETRY_INTERVAL_MS
            };
            followed.wait(current.as_ref(), Duration::from_millis(wait));
        }
    });
}

// ── Tauri command ─────────────────────────────────────────────────────────────

/// Renderer-driven presence report (called from lib/host/tauri/bridge.ts reportActivity).
/// Satisfies the HostBridge `presence.reportActivity` contract (Plan 3, decision 4).
#[tauri::command]
pub fn report_activity(state: String, port: tauri::State<'_, DaemonPort>) -> Result<(), String> {
    let parsed = match state.as_str() {
        "active" => Presence::Active,
        "idle" => Presence::Idle,
        other => return Err(format!("invalid presence state: {other}")),
    };
    post_state_sync(port.0, parsed)
}

/// Newtype wrapper so we can manage the daemon port as Tauri state
/// without colliding with any other `u16` state.
pub struct DaemonPort(pub u16);

// ── Unit tests ────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn under_threshold_is_active() {
        assert_eq!(classify(0.0), Presence::Active);
        assert_eq!(classify(299.9), Presence::Active);
    }

    #[test]
    fn at_or_over_threshold_is_idle() {
        assert_eq!(classify(300.0), Presence::Idle);
        assert_eq!(classify(900.0), Presence::Idle);
    }

    #[test]
    fn state_change_always_posts() {
        // active → idle: post regardless of elapsed
        assert!(should_post(Presence::Active, Presence::Idle, 0));
        // idle → active: post regardless of elapsed
        assert!(should_post(Presence::Idle, Presence::Active, 0));
    }

    #[test]
    fn no_post_when_state_unchanged_and_keepalive_not_due() {
        // Still active, only 60 s elapsed — no keepalive yet
        assert!(!should_post(Presence::Active, Presence::Active, 60_000));
        // Still idle, only 60 s elapsed — no keepalive for idle
        assert!(!should_post(Presence::Idle, Presence::Idle, 60_000));
    }

    #[test]
    fn active_keepalive_fires_at_4min() {
        // Exactly at the keepalive threshold
        assert!(should_post(
            Presence::Active,
            Presence::Active,
            KEEPALIVE_INTERVAL_MS
        ));
        assert!(should_post(
            Presence::Active,
            Presence::Active,
            KEEPALIVE_INTERVAL_MS + 1
        ));
    }

    #[test]
    fn idle_keepalive_never_fires() {
        // Idle does not send keepalives — mirrors idle-reporter.ts (only active keepalives)
        assert!(!should_post(
            Presence::Idle,
            Presence::Idle,
            KEEPALIVE_INTERVAL_MS
        ));
        assert!(!should_post(
            Presence::Idle,
            Presence::Idle,
            KEEPALIVE_INTERVAL_MS * 100
        ));
    }

    #[test]
    fn a_daemon_this_app_does_not_run_hears_nothing() {
        let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        other.set_nonblocking(true).unwrap();
        let port = other.local_addr().unwrap().port();
        assert!(post_state_sync(port, Presence::Active).is_err());
        assert!(other.accept().is_err(), "it was told someone is here");
    }

    #[test]
    fn a_report_that_failed_is_sent_again_on_the_next_look() {
        let mut reported = Reported::default();
        let mut heard = Vec::new();
        for (next, answers) in [
            (Presence::Active, false),
            (Presence::Active, true),
            (Presence::Active, true),
            (Presence::Idle, false),
            (Presence::Idle, true),
            (Presence::Idle, true),
        ] {
            let arrived = reported.report(next, |state| {
                heard.push((state, answers));
                answers.then_some(()).ok_or_else(|| "timed out".to_string())
            });
            assert_eq!(arrived, answers);
        }
        assert_eq!(
            heard,
            [
                (Presence::Active, false),
                (Presence::Active, true),
                (Presence::Idle, false),
                (Presence::Idle, true),
            ]
        );
    }
}
