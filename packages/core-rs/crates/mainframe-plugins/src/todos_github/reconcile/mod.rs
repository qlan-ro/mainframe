//! Pure GitHub sync reconciliation: a 3-way comparison of the
//! local task, the remote issue, and the stored baseline decides what
//! changed — never a clock alone (spec "What a sync run does"). No I/O here;
//! the `run` module is the only caller and owns every side effect.

mod fields;
mod labels;
mod state;

pub(crate) use state::{close_reason, project_status};

use crate::github_port::StateReason;
use crate::todos::types::TodoResolution;

/// The local task's synced fields, read fresh for this run. `status` is the
/// real three-value board status — `state.rs` needs it verbatim to detect the
/// `in_progress` special case (spec "State"), not just its open/closed
/// projection.
#[derive(Debug, Clone, PartialEq)]
pub struct LocalTask {
    pub title: String,
    pub body: String,
    pub status: String,
    pub resolution: Option<TodoResolution>,
    pub labels: Vec<String>,
}

/// The remote issue's synced fields, read fresh for this run. `title_at` and
/// `state_at` are the dated per-field events (`None` when the timeline can't
/// resolve one); `updated_at` is the issue's own coarse modification time,
/// the only stamp a body dispute can use (spec "What 'more recent' means").
#[derive(Debug, Clone, PartialEq)]
pub struct RemoteIssueView {
    pub title: String,
    pub body: String,
    pub state: String,
    pub reason: Option<StateReason>,
    pub labels: Vec<String>,
    pub updated_at: String,
    pub title_at: Option<String>,
    pub state_at: Option<String>,
}

/// Inbound changes superseded during an upload still need an overwrite report on retry.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Superseded {
    pub title: bool,
    pub body: bool,
    pub state: bool,
}

/// A retry also uses the last observed GitHub values for fields edited during upload.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Baseline {
    pub superseded: Superseded,
    pub title: String,
    pub body: String,
    pub state: String,
    /// GitHub's reason while `state` is closed. `None` reads as completed.
    pub reason: Option<StateReason>,
    pub labels: Vec<String>,
}

/// The per-field-family local-recency clock — never the task row's
/// general `updated_at`. Absent entries compare as unresolved, same as a
/// remote stamp that can't be read.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TouchTimes {
    pub title_at: Option<String>,
    pub body_at: Option<String>,
    pub state_at: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct LocalWrites {
    pub title: Option<String>,
    pub body: Option<String>,
    pub status: Option<String>,
    /// Written together with a `status`.
    pub resolution: Option<TodoResolution>,
    pub labels: Option<Vec<String>>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RemoteWrites {
    pub title: Option<String>,
    pub body: Option<String>,
    pub state: Option<String>,
    /// Set while `state` closes the issue.
    pub reason: Option<StateReason>,
    pub labels: Option<Vec<String>>,
}

/// Everything a reconciled overwrite needs for `github_report_rows`, minus
/// the identifying columns (`todo_id`, `todo_number`, `issue_number`, …) only
/// `run.rs` has in hand.
#[derive(Debug, Clone, PartialEq)]
pub struct ReportRowDraft {
    pub field: &'static str,
    pub winner: &'static str,
    pub rule: &'static str,
    pub local_at: Option<String>,
    pub remote_at: Option<String>,
    pub remote_coarse: bool,
    pub winning_value: String,
    pub replaced_value: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Reconciliation {
    pub local_writes: LocalWrites,
    pub remote_writes: RemoteWrites,
    pub report_rows: Vec<ReportRowDraft>,
    pub next_baseline: Baseline,
}

/// The single entry point every reconciliation goes through: title and body
/// as independent scalar disputes, state on its open/closed projection, and
/// labels as a per-item 3-way merge that never produces a report row.
pub fn reconcile(
    local: &LocalTask,
    remote: &RemoteIssueView,
    baseline: &Baseline,
    touch: &TouchTimes,
) -> Reconciliation {
    let mut local_writes = LocalWrites::default();
    let mut remote_writes = RemoteWrites::default();
    let mut report_rows = Vec::new();

    let title = reconcile_title(local, remote, baseline, touch);
    fields::apply(
        title.clone(),
        &mut local_writes.title,
        &mut remote_writes.title,
        &mut report_rows,
    );

    let body = reconcile_body(local, remote, baseline, touch);
    fields::apply(
        body.clone(),
        &mut local_writes.body,
        &mut remote_writes.body,
        &mut report_rows,
    );

    let state_outcome = state::reconcile_state(local, remote, baseline, touch);
    if let Some((status, resolution)) = state_outcome.local {
        local_writes.status = Some(status.to_owned());
        local_writes.resolution = resolution;
    }
    if let Some(sent) = state_outcome.remote {
        remote_writes.state = Some(sent.state.to_owned());
        remote_writes.reason = sent.reason;
    }
    if let Some(row) = state_outcome.report_row {
        report_rows.push(row);
    }

    let label_outcome = labels::reconcile_labels(&local.labels, &remote.labels, &baseline.labels);
    local_writes.labels = label_outcome.local_labels;
    remote_writes.labels = label_outcome.remote_labels;

    Reconciliation {
        local_writes,
        remote_writes,
        report_rows,
        next_baseline: Baseline {
            superseded: Superseded::default(),
            title: title.next_value,
            body: body.next_value,
            state: state_outcome.next.state.to_owned(),
            reason: state_outcome.next.reason,
            labels: label_outcome.next_labels,
        },
    }
}

fn reconcile_body(
    local: &LocalTask,
    remote: &RemoteIssueView,
    baseline: &Baseline,
    touch: &TouchTimes,
) -> fields::ScalarOutcome {
    fields::reconcile_scalar(fields::ScalarInput {
        field: "body",
        superseded: baseline.superseded.body,
        local_value: &local.body,
        remote_value: &remote.body,
        baseline_value: &baseline.body,
        local_at: touch.body_at.as_deref(),
        remote_at: Some(&remote.updated_at),
        remote_coarse: true,
    })
}

fn reconcile_title(
    local: &LocalTask,
    remote: &RemoteIssueView,
    baseline: &Baseline,
    touch: &TouchTimes,
) -> fields::ScalarOutcome {
    fields::reconcile_scalar(fields::ScalarInput {
        field: "title",
        superseded: baseline.superseded.title,
        local_value: &local.title,
        remote_value: &remote.title,
        baseline_value: &baseline.title,
        local_at: touch.title_at.as_deref(),
        remote_at: remote.title_at.as_deref(),
        remote_coarse: false,
    })
}
