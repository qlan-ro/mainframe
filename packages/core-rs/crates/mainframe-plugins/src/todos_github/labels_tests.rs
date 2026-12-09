use super::labels::{is_workflow_label, keep_workflow_labels};

const PREFIXED: [&str; 7] = [
    "route:full",
    "gate:human",
    "approved:qa",
    "rework:v2",
    "pipeline:ci",
    "pr:draft",
    "wayfinder:on",
];

const EXACT: [&str; 7] = [
    "needs-triage",
    "needs-info",
    "ready-for-agent",
    "ready-for-human",
    "wontfix",
    "parked",
    "dispatched",
];

const ORDINARY: [&str; 3] = ["bug", "routes", "pr-review"];

#[test]
fn prefixed_labels_are_workflow_labels() {
    for label in PREFIXED {
        assert!(
            is_workflow_label(label),
            "{label} should be a workflow label"
        );
    }
}

#[test]
fn exact_labels_are_workflow_labels() {
    for label in EXACT {
        assert!(
            is_workflow_label(label),
            "{label} should be a workflow label"
        );
    }
}

#[test]
fn ordinary_labels_are_not_workflow_labels() {
    for label in ORDINARY {
        assert!(
            !is_workflow_label(label),
            "{label} should not be a workflow label"
        );
    }
}

#[test]
fn keep_workflow_labels_preserves_local_workflow_labels() {
    let local = vec!["needs-triage".to_string(), "dispatched".to_string()];
    let remote = vec!["bug".to_string()];
    let merged = keep_workflow_labels(&local, &remote);
    assert!(merged.contains(&"needs-triage".to_string()));
    assert!(merged.contains(&"dispatched".to_string()));
    assert!(merged.contains(&"bug".to_string()));
}

#[test]
fn keep_workflow_labels_drops_workflow_labels_no_longer_local() {
    // A workflow label removed locally must not resurface via the merge.
    let local: Vec<String> = vec![];
    let remote = vec!["bug".to_string()];
    let merged = keep_workflow_labels(&local, &remote);
    assert_eq!(merged, vec!["bug".to_string()]);
}
