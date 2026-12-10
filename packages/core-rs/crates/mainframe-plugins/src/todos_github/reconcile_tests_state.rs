use crate::todos_github::reconcile::{TouchTimes, reconcile};

use super::{baseline, local, remote};

#[test]
fn both_sides_move_state_to_the_same_value_is_not_a_dispute() {
    // Local marks the task done (projects to closed) and GitHub is closed
    // independently — both sides agree, so this must not be reported as an
    // overwrite, and it must not downgrade a genuine in_progress→open tie.
    let local = local("t", "b", "done", &[]);
    let remote = remote("t", "b", "closed", &[], "2026-07-31T00:00:00Z");
    let baseline = baseline("t", "b", "open", &[]);

    let plan = reconcile(&local, &remote, &baseline, &TouchTimes::default());

    assert_eq!(plan.local_writes, Default::default());
    assert_eq!(plan.remote_writes, Default::default());
    assert!(plan.report_rows.is_empty());
    assert_eq!(plan.next_baseline.state, "closed");
}

#[test]
fn both_sides_move_state_to_open_preserves_in_progress() {
    // Baseline closed; local reopens to in_progress (projects open) and
    // GitHub is independently reopened. The projections agree, so nothing
    // should overwrite the richer local `in_progress` status.
    let local = local("t", "b", "in_progress", &[]);
    let remote = remote("t", "b", "open", &[], "2026-07-31T00:00:00Z");
    let baseline = baseline("t", "b", "closed", &[]);

    let plan = reconcile(&local, &remote, &baseline, &TouchTimes::default());

    assert_eq!(plan.local_writes, Default::default());
    assert_eq!(plan.remote_writes, Default::default());
    assert!(plan.report_rows.is_empty());
    assert_eq!(plan.next_baseline.state, "open");
}
