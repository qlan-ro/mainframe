//! The sync run around the fields: which GitHub errors it survives, one run
//! per project at a time, and the reports it keeps.

use std::time::Duration;

use axum::http::StatusCode;
use serde_json::{Value, json};

use super::fake_github::issue_url;
use crate::github_port::GitHubPortError;
use crate::test_support::Harness;

fn fields(title: &str) -> Value {
    json!({ "title": title, "body": "B", "state": "open", "labels": [] })
}

/// A linked project whose pairs `1..=pairs` each have an unsent local title.
async fn edited(pairs: u64) -> Harness {
    let h = Harness::new().await;
    h.link().await;
    for number in 1..=pairs {
        h.add_pair(number, &fields("Old"), &fields("New")).await;
    }
    h
}

#[tokio::test]
async fn an_error_about_one_issue_marks_its_pair_and_the_run_goes_on() {
    let h = edited(4).await;
    let failures = [
        (GitHubPortError::NotFound, "remotely-unlinked"),
        (GitHubPortError::Moved, "remotely-unlinked"),
        (
            GitHubPortError::Request {
                status: 503,
                message: "server error".into(),
            },
            "errored",
        ),
    ];
    let mut pairs = vec![];
    for (number, (error, state)) in (1..).zip(&failures) {
        h.github.fail_issue(number, error);
        pairs.push(json!({
            "todoId": format!("t{number}"), "todoNumber": number, "issueNumber": number,
            "issueUrl": issue_url(number), "pairState": state, "stateReason": error.to_string(),
        }));
    }
    pairs.push(json!({
        "todoId": "t4", "todoNumber": 4, "issueNumber": 4,
        "issueUrl": issue_url(4), "pairState": "clean", "stateReason": null,
    }));

    let run = h.sync().await;

    assert_eq!(
        (&run["reached"], &run["pairsReconciled"]),
        (&json!(4), &json!(1))
    );
    assert_eq!(run["failure"], Value::Null);
    assert_eq!(h.get("/github/pairs").await, json!({ "pairs": pairs }));
    assert_eq!(h.get("/github/report").await["report"]["rows"], json!([]));
    let todos = h.get("/todos").await;
    let titles: Vec<&Value> = todos["todos"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| &t["title"])
        .collect();
    assert_eq!(titles, ["New"; 4], "a lost issue never costs the task");

    h.github.take_calls();
    h.sync().await;
    let retried = [json!(["get", 3]), json!(["get", 4])];
    assert_eq!(
        h.github.take_calls(),
        retried,
        "an unlinked pair is not fetched again"
    );
}

#[tokio::test]
async fn an_error_about_github_itself_stops_the_run_and_keeps_what_was_synced() {
    let failures = [
        (
            GitHubPortError::Auth("bad token".into()),
            "auth",
            "authentication failed: bad token",
        ),
        (
            GitHubPortError::RateLimited {
                wait: Duration::from_secs(30),
            },
            "rate-limit",
            "rate limited, retry after 30s",
        ),
        (
            GitHubPortError::Network("offline".into()),
            "network",
            "network error: offline",
        ),
    ];
    for (error, kind, message) in failures {
        let h = edited(3).await;
        h.github.fail_issue(2, &error);

        let run = h.sync().await;

        let failure = json!({ "kind": kind, "message": message, "reached": 2, "total": 3 });
        assert_eq!(run["failure"], failure);
        assert_eq!(run["pairsReconciled"], 1, "{kind}");
        let sent = json!(["update", 1, { "title": "New" }]);
        let calls = [json!(["get", 1]), sent, json!(["get", 2])];
        assert_eq!(
            h.github.take_calls(),
            calls,
            "{kind}: no retry, pair 3 is not reached"
        );
        let pairs = h.sql(
            "SELECT json_array(base_title, pair_state) FROM github_pairs ORDER BY issue_number",
            &[],
        );
        let untouched = json!(["Old", "clean"]);
        let expected = [json!(["New", "clean"]), untouched.clone(), untouched];
        assert_eq!(pairs.await, expected, "{kind}");
    }
}

/// GitHub drops them without an error when the account cannot set labels.
#[tokio::test]
async fn labels_github_dropped_stay_on_the_task_and_are_sent_again() {
    let h = Harness::new().await;
    h.link().await;
    h.github.drop_labels(true);
    let labels = json!(["bug", "route:frontend"]);
    let todo = h
        .create_todo(json!({ "title": "T", "labels": labels }))
        .await;
    let body = json!({ "projectId": h.project, "todoId": todo["id"] });
    let (status, _) = h.call("POST /github/publish", body).await;
    assert_eq!(status, StatusCode::OK);
    for run in 1..=2 {
        h.sync().await;
        let todos = h.get("/todos").await;
        assert_eq!(todos["todos"][0]["labels"], labels, "sync {run}");
    }

    h.github.drop_labels(false);
    h.sync().await;

    let issues = h.get("/github/issues").await;
    assert_eq!(issues["issues"][0]["labels"], json!(["bug"]));
    let todos = h.get("/todos").await;
    assert_eq!(todos["todos"][0]["labels"], labels);
}

#[tokio::test]
async fn a_project_syncs_once_at_a_time_and_a_dropped_run_frees_it() {
    let h = edited(1).await;
    let (reached, _resume) = h.github.pause_next_call();
    let mut run = Box::pin(h.sync());
    tokio::select! {
        run = &mut run => panic!("finished while GitHub was paused: {run}"),
        reached = reached => reached.unwrap(),
    }
    assert_eq!(h.get("/github/link").await["running"], true);
    let second = h
        .call("POST /github/sync", json!({ "projectId": h.project }))
        .await;
    let busy = json!({ "error": "A sync is already running for this project." });
    assert_eq!(second, (StatusCode::CONFLICT, busy));

    drop(run);

    assert_eq!(h.get("/github/link").await["running"], false);
    h.sync().await;
}

#[tokio::test]
async fn an_interrupted_run_keeps_the_text_it_replaced() {
    let h = Harness::new().await;
    h.link().await;
    let body = |text: &str| json!({ "title": "T", "body": text, "state": "open", "labels": [] });
    h.add_pair(1, &body("Old"), &body("Mine")).await;
    h.add_pair(2, &body("Old"), &body("Old")).await;
    h.github.edit_issue(1, |issue| issue.body = "Theirs".into());
    let (first, resume) = h.github.pause_next_call();
    let reach_second = async {
        first.await.unwrap();
        let (second, hold) = h.github.pause_next_call();
        resume.send(()).unwrap();
        second.await.unwrap();
        hold
    };

    tokio::select! {
        run = h.sync() => panic!("finished while GitHub was paused: {run}"),
        _hold = reach_second => {}
    }

    let task = h.sql("SELECT json_quote(body) FROM todos WHERE id = 't1'", &[]);
    assert_eq!(task.await, ["Theirs"]);
    let report = h.get("/github/report").await["report"].take();
    assert_eq!(report["rows"].as_array().unwrap().len(), 1, "{report}");
    assert_eq!(report["rows"][0]["replacedValue"], "Mine");
    assert_eq!(report["pairsReconciled"], 1);
    let failure = json!({
        "kind": "network", "message": "The sync had not finished when this report was saved.",
        "reached": 1, "total": 2,
    });
    assert_eq!(report["failure"], failure);
}

#[tokio::test]
async fn a_run_that_outlives_its_link_leaves_no_trace() {
    for relink in [false, true] {
        let h = edited(1).await;
        h.github
            .edit_issue(1, |issue| issue.title = "Theirs".into());
        let (reached, resume) = h.github.pause_next_call();
        let replace_link = async {
            reached.await.unwrap();
            h.unlink().await;
            if relink {
                h.link().await;
            }
            resume.send(()).unwrap();
        };

        tokio::join!(h.sync(), replace_link);

        let link = h.get("/github/link").await;
        assert_eq!(link["link"].is_object(), relink, "{link}");
        assert_eq!(
            link["link"]["lastSyncedAt"],
            Value::Null,
            "relinked: {relink}"
        );
        assert_eq!(link["latestRunId"], Value::Null, "relinked: {relink}");
        let todos = h.get("/todos").await;
        assert_eq!(
            todos["todos"][0]["title"], "New",
            "nothing is replaced without a report"
        );
    }
}

#[tokio::test]
async fn the_ten_newest_runs_keep_their_report() {
    let h = edited(1).await;
    let mut runs = vec![];
    for _ in 0..11 {
        runs.push(h.sync().await["runId"].as_str().unwrap().to_string());
    }
    for (index, run) in runs.iter().enumerate() {
        let request = format!("GET /github/report?projectId={}&runId={run}", h.project);
        let (_, body) = h.call(&request, Value::Null).await;
        let kept = (index > 0).then_some(run.as_str());
        assert_eq!(body["report"]["runId"].as_str(), kept, "run {index}");
    }
    assert_eq!(h.get("/github/report").await["report"]["runId"], runs[10]);
}

#[tokio::test]
async fn an_edit_while_github_is_answering_is_reconciled_and_reported() {
    let h = Harness::new().await;
    h.link().await;
    h.add_pair(1, &fields("Old"), &fields("Old")).await;
    h.github.edit_issue(1, |issue| issue.body = "Theirs".into());
    let (reached, resume) = h.github.pause_next_call();
    let edit = async {
        reached.await.unwrap();
        let (status, _) = h.call("PATCH /todos/t1", json!({ "body": "Mine" })).await;
        assert_eq!(status, StatusCode::OK);
        resume.send(()).unwrap();
    };

    let (run, ()) = tokio::join!(h.sync(), edit);

    assert_eq!(run["pairsReconciled"], 1);
    assert_eq!(h.get("/todos").await["todos"][0]["body"], "Mine");
    let report = h.get("/github/report").await["report"].take();
    assert_eq!(report["rows"][0]["replacedValue"], "Theirs");
    assert_eq!(report["rows"][0]["winningValue"], "Mine");
}
