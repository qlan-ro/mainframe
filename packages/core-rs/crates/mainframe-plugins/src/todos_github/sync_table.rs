//! The table behind `sync_tests.rs`: every case is one pair of the same
//! `POST /github/sync`, described by what each side changed since the last one.

use serde_json::{Value, json};

use crate::test_support::Harness;

/// One label per workflow prefix, then every exact workflow label.
pub(super) const WORKFLOW: [&str; 14] = [
    "route:full",
    "gate:human",
    "approved:qa",
    "rework:v2",
    "pipeline:ci",
    "pr:draft",
    "wayfinder:on",
    "needs-triage",
    "needs-info",
    "ready-for-agent",
    "ready-for-human",
    "wontfix",
    "parked",
    "dispatched",
];

/// `base`, `local`, `remote` and `task` hold only what differs: from title
/// "T", body "B", state "open" and no labels in `base`, from `base` on each
/// side, from `local` in `task`. The state is a board status on the task side.
#[derive(Default)]
pub(super) struct Case {
    pub(super) name: &'static str,
    pub(super) base: Value,
    pub(super) local: Value,
    pub(super) remote: Value,
    /// When the task's title and body last changed.
    pub(super) touched: Option<&'static str>,
    /// When the issue was last renamed, and last modified at all.
    pub(super) renamed: Option<&'static str>,
    pub(super) modified: Option<&'static str>,
    /// The patch GitHub receives; null when it must receive none.
    pub(super) sent: Value,
    /// What the sync changes in the task.
    pub(super) task: Value,
    /// The report row, or null: field, rule, winner, winning value, replaced value,
    /// local time, remote time, whether the remote time is coarse.
    pub(super) report: Value,
}

fn with(fields: &Value, changes: &Value) -> Value {
    let mut fields = fields.clone();
    for (key, value) in changes.as_object().into_iter().flatten() {
        assert!(fields.get(key).is_some(), "unknown field {key}");
        fields[key] = value.clone();
    }
    fields
}

async fn add(h: &Harness, number: u64, case: &Case) {
    let initial = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    let base = with(&initial, &case.base);
    h.add_pair(number, &base, &with(&base, &case.local)).await;
    h.github.put_issue(number, &with(&base, &case.remote));
    if let Some(at) = case.modified {
        h.github
            .edit_issue(number, |issue| issue.updated_at = at.into());
    }
    if let Some(at) = case.renamed {
        h.github.set_renamed_at(number, at);
    }
    if let Some(at) = case.touched {
        let sql =
            "INSERT INTO github_touch VALUES ('t' || ?1, 'title', ?2), ('t' || ?1, 'body', ?2)";
        h.sql(sql, &[&number.to_string(), at]).await;
    }
}

const TASKS: &str = "SELECT json_object('title', title, 'body', body, 'state', status,
    'labels', json(labels)) FROM todos ORDER BY number";
const PAIRS: &str = "SELECT json_array(json_object('title', base_title, 'body', base_body,
    'state', base_state, 'labels', json(base_labels)), pair_state, state_reason)
    FROM github_pairs ORDER BY issue_number";
const TOUCHES: &str = "SELECT json_array(todo_id, field, changed_at) FROM github_touch ORDER BY 1";

/// Syncs all cases in one run and compares each pair with its case.
pub(super) async fn check(cases: &[Case]) {
    let h = Harness::new().await;
    h.link().await;
    for (number, case) in (1..).zip(cases) {
        add(&h, number, case).await;
    }
    h.create_todo(json!({ "title": "Not paired" })).await;
    // Each case also shows that a run clears an earlier failure.
    h.sql(
        "UPDATE github_pairs SET pair_state = 'errored', state_reason = 'earlier'",
        &[],
    )
    .await;
    let (before, touched) = (h.sql(TASKS, &[]).await, h.sql(TOUCHES, &[]).await);

    let run = h.sync().await;

    let calls = h.github.take_calls();
    let (after, pairs) = (h.sql(TASKS, &[]).await, h.sql(PAIRS, &[]).await);
    let mut report = h.get("/github/report").await["report"].take();
    let rows = report["rows"].take();
    for (index, case) in cases.iter().enumerate() {
        let name = case.name;
        let call = |method| calls.iter().find(|c| c[0] == method && c[1] == index + 1);
        let sent = call("update").map_or(Value::Null, |call| call[2].clone());
        assert_eq!(sent, case.sent, "{name}: sent");
        let two_sided = !case.local.is_null() && !case.remote.is_null();
        assert!(
            two_sided || call("times").is_none(),
            "{name}: needs no timeline"
        );

        let mut agreed = with(&before[index], &case.task);
        assert_eq!(after[index], agreed, "{name}: task");
        agreed["state"] = json!(if agreed["state"] == "done" {
            "closed"
        } else {
            "open"
        });
        let labels = agreed["labels"].as_array_mut().unwrap();
        labels.retain(|label| !WORKFLOW.iter().any(|workflow| label == workflow));
        let state = if case.report.is_null() {
            "clean"
        } else {
            "overwritten"
        };
        assert_eq!(
            pairs[index],
            json!([agreed, state, null]),
            "{name}: baseline and state"
        );

        let row = rows
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["issueNumber"] == index + 1);
        let row = row.map_or(Value::Null, |row| {
            assert_eq!(row["todoNumber"], index + 1, "{name}");
            assert_eq!(row["todoTitle"], before[index]["title"], "{name}");
            let keys = ["field", "rule", "winner", "winningValue", "replacedValue"];
            let times = ["localAt", "remoteAt", "remoteCoarse"];
            keys.iter()
                .chain(&times)
                .map(|key| row[key].clone())
                .collect()
        });
        assert_eq!(row, case.report, "{name}: report row");
    }

    let (pairs, reports) = (
        cases.len(),
        cases.iter().filter(|c| !c.report.is_null()).count(),
    );
    assert_eq!(
        after[pairs], before[pairs],
        "an unpaired task stays as it was"
    );
    let reads = calls.iter().filter(|call| call[0] == "get").count();
    assert_eq!(
        reads, pairs,
        "one read per pair, none for the unpaired task"
    );
    let summary = json!({
        "runId": report["runId"], "finishedAt": report["finishedAt"], "failure": null,
        "pairsReconciled": pairs, "reached": pairs, "total": pairs, "overwrites": reports,
    });
    assert_eq!(run, summary);

    let again = h.sync().await;
    assert_eq!(
        again["overwrites"], 0,
        "what the first run applied is not a new edit"
    );
    assert!(
        h.github.take_calls().iter().all(|call| call[0] == "get"),
        "nothing left to send"
    );
    assert_eq!(
        h.sql(TOUCHES, &[]).await,
        touched,
        "a sync never stamps a local edit"
    );
}
