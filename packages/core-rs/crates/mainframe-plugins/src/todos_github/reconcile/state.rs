//! State reconciliation: the board's three-value status and its close reason
//! project onto GitHub's open/closed and reason before any comparison runs, and
//! baselines only ever store that projection (spec "State").

use super::fields::decide_winner;
use super::{Baseline, LocalTask, RemoteIssueView, ReportRowDraft, TouchTimes};
use crate::github_port::StateReason;
use crate::todos::types::TodoResolution;

/// An issue as GitHub models it. `reason` is set exactly while it is closed.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Projected {
    pub state: &'static str,
    pub reason: Option<StateReason>,
}

impl Projected {
    fn new(state: &str, reason: Option<StateReason>) -> Self {
        if state != "closed" {
            return Self {
                state: "open",
                reason: None,
            };
        }
        Self {
            state: "closed",
            reason: Some(reason.unwrap_or(StateReason::Completed)),
        }
    }

    fn of_task(task: &LocalTask) -> Self {
        Self::new(
            project_status(&task.status),
            Some(close_reason(task.resolution.as_ref())),
        )
    }

    /// The board status and reason this becomes on a task that has `current`.
    fn on_board(self, current: Option<&TodoResolution>) -> (&'static str, Option<TodoResolution>) {
        let Some(reason) = self.reason else {
            return ("open", None);
        };
        let resolution = match reason {
            StateReason::Completed => None,
            StateReason::Duplicate => Some(TodoResolution::Duplicate),
            // GitHub has one word for the reasons the board tells apart.
            StateReason::NotPlanned => current
                .filter(|kept| close_reason(Some(kept)) == StateReason::NotPlanned)
                .cloned()
                .or(Some(TodoResolution::WontFix)),
        };
        ("done", resolution)
    }

    fn told(self) -> String {
        match self.reason {
            Some(StateReason::NotPlanned) => format!("{} as not planned", self.state),
            Some(StateReason::Duplicate) => format!("{} as duplicate", self.state),
            _ => self.state.to_owned(),
        }
    }
}

pub(super) struct StateOutcome {
    pub local: Option<(&'static str, Option<TodoResolution>)>,
    pub remote: Option<Projected>,
    pub next: Projected,
    pub report_row: Option<ReportRowDraft>,
}

pub(super) fn reconcile_state(
    local: &LocalTask,
    remote: &RemoteIssueView,
    baseline: &Baseline,
    touch: &TouchTimes,
) -> StateOutcome {
    let ours = Projected::of_task(local);
    let theirs = Projected::new(&remote.state, remote.reason);
    let base = Projected::new(&baseline.state, baseline.reason);
    let settled = |next| StateOutcome {
        local: None,
        remote: None,
        next,
        report_row: None,
    };

    match (ours != base, theirs != base) {
        (false, false) => settled(base),
        (true, false) if baseline.superseded.state => {
            resolve_dispute(local, (ours, theirs), remote, touch, true)
        }
        (true, false) => StateOutcome {
            remote: Some(ours),
            ..settled(ours)
        },
        // Closing an in-progress task discards a status GitHub cannot represent.
        (false, true) => StateOutcome {
            local: Some(theirs.on_board(local.resolution.as_ref())),
            report_row: (local.status == "in_progress" && theirs.state == "closed").then(|| {
                ReportRowDraft {
                    field: "state",
                    winner: "github",
                    rule: "in-progress-close",
                    local_at: None,
                    remote_at: None,
                    remote_coarse: false,
                    winning_value: theirs.told(),
                    replaced_value: local.status.clone(),
                }
            }),
            ..settled(theirs)
        },
        // Both sides moved off the baseline and landed on the same value:
        // there's no dispute to resolve, and picking a "winner" would fabricate
        // a report row and fire a redundant write at the "loser".
        (true, true) if ours == theirs => settled(theirs),
        (true, true) => resolve_dispute(local, (ours, theirs), remote, touch, false),
    }
}

fn resolve_dispute(
    local: &LocalTask,
    (ours, theirs): (Projected, Projected),
    remote: &RemoteIssueView,
    touch: &TouchTimes,
    superseded: bool,
) -> StateOutcome {
    let local_at = touch.state_at.as_deref();
    let remote_at = if superseded {
        None
    } else {
        remote.state_at.as_deref()
    };
    let (local_wins, rule) = decide_winner(local_at, remote_at, superseded);
    let held = match &local.resolution {
        Some(reason) => format!("{} ({})", local.status, reason.as_str()),
        None => local.status.clone(),
    };
    let (winning_value, replaced_value) = if local_wins {
        (held, theirs.told())
    } else {
        (theirs.told(), held)
    };
    StateOutcome {
        local: (!local_wins).then(|| theirs.on_board(local.resolution.as_ref())),
        remote: local_wins.then_some(ours),
        next: if local_wins { ours } else { theirs },
        report_row: Some(ReportRowDraft {
            field: "state",
            winner: if local_wins { "local" } else { "github" },
            rule,
            local_at: local_at.map(str::to_string),
            remote_at: remote_at.map(str::to_string),
            remote_coarse: false,
            winning_value,
            replaced_value,
        }),
    }
}

/// The issue state a board status maps to: only `done` is closed.
pub(crate) fn project_status(status: &str) -> &'static str {
    if status == "done" { "closed" } else { "open" }
}

/// What GitHub is told about a done task that has `resolution`.
pub(crate) fn close_reason(resolution: Option<&TodoResolution>) -> StateReason {
    match resolution {
        None => StateReason::Completed,
        Some(TodoResolution::Duplicate) => StateReason::Duplicate,
        Some(_) => StateReason::NotPlanned,
    }
}
