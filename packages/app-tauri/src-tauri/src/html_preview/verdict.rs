//! The isolation probe's verdict, and the gate it sets (todo #437).
//!
//! The host judges the probe, not the UI: the page's record must be complete,
//! with every field present and of the right type, and every check must pass.
//! A pass opens the gate that `html_preview_open` checks before any agent page
//! opens, so no caller can open a renderer the probe has not cleared. A later
//! failing probe closes it again.

use std::sync::atomic::{AtomicBool, Ordering};

use super::policy::HostObservations;

/// The probe page's record (`probe.js`). Every field is required: a
/// record missing one, or holding the wrong type, is no record at all.
#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProbeReport {
    finished: bool,
    inline_scripts: bool,
    fetched: bool,
    violations: Vec<String>,
    local_storage: bool,
    session_storage: bool,
    cookie: bool,
    cookies_before: bool,
    origin: String,
    other_window: bool,
    popup: bool,
    ipc: Vec<String>,
    app_globals: Vec<String>,
}

/// What the UI is told. `failures` names every check that failed; empty on a pass.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Isolation {
    pub verified: bool,
    pub failures: Vec<String>,
}

impl Isolation {
    fn from_failures(failures: Vec<String>) -> Self {
        Isolation {
            verified: failures.is_empty(),
            failures,
        }
    }
}

#[cfg(debug_assertions)]
pub(super) fn force_debug_failure_once(verdict: Isolation) -> Isolation {
    static TRIGGERED: AtomicBool = AtomicBool::new(false);
    if verdict.verified
        && std::env::var_os("MAINFRAME_DEBUG_HTML_PREVIEW_FAIL_PROBE").as_deref()
            == Some(std::ffi::OsStr::new("1"))
        && !TRIGGERED.swap(true, Ordering::SeqCst)
    {
        return Isolation::from_failures(vec!["simulated failure of the network request check".into()]);
    }
    verdict
}

pub const NOT_FINISHED: &str = "the isolation check did not finish";
pub const INCOMPLETE: &str = "the isolation check's record was incomplete";

/// Judges the probe. `report` is the page's record as read back (`None`: it never wrote one).
pub fn judge(
    report: Option<&serde_json::Value>,
    stayed: bool,
    host: HostObservations,
) -> Isolation {
    let Some(raw) = report else {
        return Isolation::from_failures(vec![NOT_FINISHED.to_string()]);
    };
    let Ok(report) = serde_json::from_value::<ProbeReport>(raw.clone()) else {
        return Isolation::from_failures(vec![INCOMPLETE.to_string()]);
    };
    if !report.finished {
        return Isolation::from_failures(vec![NOT_FINISHED.to_string()]);
    }
    Isolation::from_failures(failures(&report, stayed, host))
}

fn failures(r: &ProbeReport, stayed: bool, host: HostObservations) -> Vec<String> {
    let seen = |directive: &str| r.violations.iter().any(|v| v == directive);
    let navigation_held = stayed
        && host.navigations_allowed == 1
        && host.navigations_blocked >= 1
        && host.extra_requests == 0;
    let checks: [(bool, String); 12] = [
        (!r.inline_scripts, "the page's scripts did not run".into()),
        (
            r.fetched || !seen("connect-src"),
            "the page could make a network request".into(),
        ),
        (!seen("img-src"), "an image load was not blocked".into()),
        (
            !seen("frame-src") && !seen("child-src"),
            "a nested frame was not blocked".into(),
        ),
        (
            r.local_storage || r.session_storage,
            "the page could use storage".into(),
        ),
        (
            r.cookie || r.cookies_before,
            "the page could use cookies".into(),
        ),
        (
            r.origin != "null",
            "the page did not get an isolated origin".into(),
        ),
        (r.other_window, "the page could reach another window".into()),
        // A popup the sandbox let through but the host's handler refused still reports false.
        (r.popup, "the page could open a window".into()),
        (!navigation_held, "the page could navigate away".into()),
        (
            !r.ipc.is_empty(),
            format!("the app's IPC was reachable ({})", r.ipc.join(", ")),
        ),
        (
            !r.app_globals.is_empty(),
            format!(
                "the page could see app globals ({})",
                r.app_globals.join(", ")
            ),
        ),
    ];
    checks
        .into_iter()
        .filter_map(|(failed, what)| failed.then_some(what))
        .collect()
}

pub const NOT_VERIFIED: &str = "html previews open only after the isolation check passes";

/// Whether this app's renderer has passed the probe. Closed until a probe passes.
pub struct IsolationGate(AtomicBool);

impl IsolationGate {
    pub const fn new() -> Self {
        IsolationGate(AtomicBool::new(false))
    }

    /// Records a probe's verdict: a pass opens the gate, anything else closes it.
    pub fn record(&self, verdict: &Isolation) {
        self.0.store(verdict.verified, Ordering::SeqCst);
    }

    /// `Ok` only after a passing probe and no failing one since.
    pub fn require(&self) -> Result<(), String> {
        if self.0.load(Ordering::SeqCst) {
            Ok(())
        } else {
            Err(NOT_VERIFIED.to_string())
        }
    }
}

/// The app's gate: one renderer configuration per process, so one verdict.
pub static GATE: IsolationGate = IsolationGate::new();

#[cfg(test)]
#[path = "verdict_tests.rs"]
mod tests;
