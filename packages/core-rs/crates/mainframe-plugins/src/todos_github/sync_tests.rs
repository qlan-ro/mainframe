//! What a sync does with each field, as cases for the table in
//! `sync_table.rs`.

use serde_json::{Value, json};

use super::sync_table::{Case, WORKFLOW, check};
use crate::github_port::{IssueState, StateReason};
use crate::test_support::Harness;

const EARLY: &str = "2026-01-10T00:00:00Z";
const LATE: &str = "2026-01-20T00:00:00Z";
const ORDINARY: [&str; 3] = ["bug", "routes", "pr-review"];

#[tokio::test]
async fn titles_and_bodies_follow_the_side_that_changed_or_the_newer_edit() {
    check(&[
        Case {
            name: "only the modification time moved",
            modified: Some(LATE),
            ..Case::default()
        },
        Case {
            name: "a one-sided local edit beats any timestamp",
            local: json!({ "title": "L", "body": "L" }),
            touched: Some(EARLY),
            modified: Some(LATE),
            sent: json!({ "title": "L", "body": "L" }),
            ..Case::default()
        },
        Case {
            name: "a one-sided GitHub edit beats any timestamp",
            remote: json!({ "title": "R", "body": "R" }),
            touched: Some(LATE),
            modified: Some(EARLY),
            task: json!({ "title": "R", "body": "R" }),
            ..Case::default()
        },
        Case {
            name: "the newer GitHub title wins",
            local: json!({ "title": "L" }),
            remote: json!({ "title": "R" }),
            touched: Some(EARLY),
            renamed: Some(LATE),
            task: json!({ "title": "R" }),
            report: json!(["title", "recency", "github", "R", "L", EARLY, LATE, false]),
            ..Case::default()
        },
        Case {
            name: "the newer local title wins",
            local: json!({ "title": "L" }),
            remote: json!({ "title": "R" }),
            touched: Some(LATE),
            renamed: Some(EARLY),
            sent: json!({ "title": "L" }),
            report: json!([
                "title",
                "recency",
                "mainframe",
                "L",
                "R",
                LATE,
                EARLY,
                false
            ]),
            ..Case::default()
        },
        Case {
            name: "stamps in the same second tie to GitHub",
            local: json!({ "title": "L" }),
            remote: json!({ "title": "R" }),
            touched: Some("2026-01-10T00:00:00.900Z"),
            renamed: Some("2026-01-10T00:00:00.100Z"),
            task: json!({ "title": "R" }),
            report: json!([
                "title",
                "tie",
                "github",
                "R",
                "L",
                "2026-01-10T00:00:00.900Z",
                "2026-01-10T00:00:00.100Z",
                false,
            ]),
            ..Case::default()
        },
        Case {
            name: "a rename GitHub cannot date ties to GitHub",
            local: json!({ "title": "L" }),
            remote: json!({ "title": "R" }),
            touched: Some(LATE),
            task: json!({ "title": "R" }),
            report: json!(["title", "tie", "github", "R", "L", LATE, null, false]),
            ..Case::default()
        },
        Case {
            name: "a disputed body is dated by the issue's modification time",
            local: json!({ "body": "L" }),
            remote: json!({ "body": "R" }),
            touched: Some(EARLY),
            modified: Some(LATE),
            task: json!({ "body": "R" }),
            report: json!(["body", "recency", "github", "R", "L", EARLY, LATE, true]),
            ..Case::default()
        },
        Case {
            name: "the same edit on both sides is no dispute",
            local: json!({ "title": "Same" }),
            remote: json!({ "title": "Same" }),
            touched: Some(LATE),
            renamed: Some(EARLY),
            ..Case::default()
        },
    ])
    .await;
}

#[tokio::test]
async fn labels_merge_per_item_and_workflow_labels_never_cross() {
    let mixed = [WORKFLOW.as_slice(), &ORDINARY].concat();
    check(&[
        Case {
            name: "workflow labels stay here",
            local: json!({ "labels": mixed }),
            sent: json!({ "labels": ORDINARY }),
            ..Case::default()
        },
        Case {
            name: "workflow labels on GitHub stay there",
            remote: json!({ "labels": mixed }),
            task: json!({ "labels": ORDINARY }),
            ..Case::default()
        },
        Case {
            name: "a new GitHub label keeps the local workflow labels",
            local: json!({ "labels": ["needs-triage", "dispatched"] }),
            remote: json!({ "labels": ["bug"] }),
            task: json!({ "labels": ["bug", "needs-triage", "dispatched"] }),
            ..Case::default()
        },
        Case {
            name: "labels added on each side are merged",
            local: json!({ "labels": ["alpha"] }),
            remote: json!({ "labels": ["beta"] }),
            sent: json!({ "labels": ["alpha", "beta"] }),
            task: json!({ "labels": ["alpha", "beta"] }),
            ..Case::default()
        },
        Case {
            name: "a label removed on GitHub is removed here",
            base: json!({ "labels": ["feature"] }),
            remote: json!({ "labels": [] }),
            task: json!({ "labels": [] }),
            ..Case::default()
        },
        Case {
            name: "a label removed on both sides stays gone",
            base: json!({ "labels": ["feature"] }),
            local: json!({ "labels": [] }),
            remote: json!({ "labels": [] }),
            ..Case::default()
        },
        Case {
            name: "another order is no change",
            base: json!({ "labels": ["alpha", "beta"] }),
            remote: json!({ "labels": ["beta", "alpha"] }),
            ..Case::default()
        },
    ])
    .await;
}

#[tokio::test]
async fn done_maps_to_closed_and_in_progress_is_kept() {
    let closed = || json!({ "state": "closed" });
    let state = |state: &str| json!({ "state": state });
    check(&[
        Case {
            name: "a done task closes the issue as completed",
            local: state("done"),
            sent: json!({ "state": "closed", "state_reason": "completed" }),
            ..Case::default()
        },
        Case {
            name: "a task moved off done reopens the issue",
            base: closed(),
            local: state("open"),
            sent: state("open"),
            ..Case::default()
        },
        Case {
            name: "a closed issue finishes the task",
            remote: closed(),
            task: state("done"),
            ..Case::default()
        },
        Case {
            name: "a reopened issue reopens the task",
            base: closed(),
            local: state("done"),
            remote: state("open"),
            task: state("open"),
            ..Case::default()
        },
        Case {
            name: "in progress is open on GitHub",
            local: state("in_progress"),
            ..Case::default()
        },
        Case {
            name: "closing the issue of a task in progress is reported",
            local: state("in_progress"),
            remote: closed(),
            task: state("done"),
            report: json!([
                "state",
                "in-progress-close",
                "github",
                "closed",
                "in_progress",
                null,
                null,
                false,
            ]),
            ..Case::default()
        },
        Case {
            name: "done and closed at once is no dispute",
            local: state("done"),
            remote: closed(),
            ..Case::default()
        },
        Case {
            name: "both reopened keeps the task in progress",
            base: closed(),
            local: state("in_progress"),
            remote: state("open"),
            ..Case::default()
        },
    ])
    .await;
}

#[tokio::test]
async fn the_reason_a_task_closed_travels_both_ways() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h
        .create_todo(json!({ "title": "T", "status": "done" }))
        .await;
    let request = format!("PATCH /todos/{}", todo["id"].as_str().unwrap());
    let edit = |body: Value| h.call(&request, body);
    let sync = async || {
        h.github.take_calls();
        let overwrites = h.sync().await["overwrites"].take();
        let mut calls = h.github.take_calls();
        calls.retain(|call| call[0] == "update");
        let sent: Vec<Value> = calls
            .iter()
            .map(|call| call[2]["state_reason"].clone())
            .collect();
        let task = h.get("/todos").await["todos"][0].take();
        json!([sent, overwrites, task["status"], task["resolution"]])
    };
    let on_github = |state: IssueState, reason: Option<StateReason>| {
        h.github.edit_issue(1, |issue| {
            (issue.state, issue.state_reason) = (state, reason);
        });
    };

    edit(json!({ "resolution": "duplicate" })).await;
    let publish = json!({ "projectId": h.project, "todoId": todo["id"] });
    h.call("POST /github/publish", publish).await;
    let closed = h.github.take_calls().pop().unwrap();
    assert_eq!(closed[2]["state_reason"], "duplicate", "published");
    assert_eq!(sync().await, json!([[], 0, "done", "duplicate"]));

    edit(json!({ "resolution": "invalid" })).await;
    assert_eq!(sync().await, json!([["not_planned"], 0, "done", "invalid"]));
    assert_eq!(sync().await, json!([[], 0, "done", "invalid"]));
    edit(json!({ "resolution": null })).await;
    assert_eq!(sync().await, json!([["completed"], 0, "done", null]));

    on_github(IssueState::Closed, Some(StateReason::NotPlanned));
    assert_eq!(sync().await, json!([[], 0, "done", "wont_fix"]));
    on_github(IssueState::Open, None);
    assert_eq!(sync().await, json!([[], 0, "open", null]));
    on_github(IssueState::Closed, None);
    assert_eq!(sync().await, json!([[], 0, "done", null]));

    edit(json!({ "resolution": "duplicate" })).await;
    on_github(IssueState::Closed, Some(StateReason::NotPlanned));
    assert_eq!(sync().await, json!([[], 1, "done", "wont_fix"]));
    let row = h.get("/github/report").await["report"]["rows"][0].take();
    let told = json!([row["winningValue"], row["replacedValue"]]);
    assert_eq!(told, json!(["closed as not planned", "done (duplicate)"]));
}
