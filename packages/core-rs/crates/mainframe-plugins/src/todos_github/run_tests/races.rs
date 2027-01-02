use super::*;
use crate::github_port::{IssueState, StateReason};
use tokio::sync::oneshot::{Receiver, Sender};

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

async fn edit_during_update(
    h: &Harness,
    reading: Receiver<()>,
    send: Sender<()>,
    patch: Value,
) -> Sender<()> {
    reading.await.unwrap();
    let (writing, resume) = h.github.pause_next_call();
    send.send(()).unwrap();
    writing.await.unwrap();
    assert_eq!(h.call("PATCH /todos/t1", patch).await.0, StatusCode::OK);
    h.github
        .edit_issue(1, |issue| issue.updated_at = "2099-01-02T00:00:00Z".into());
    resume
}

#[tokio::test]
async fn edits_during_update_survive_our_own_newer_issue_timestamp() {
    let h = Harness::new().await;
    h.link().await;
    let mut local = fields("Old");
    local["body"] = json!("Mine1");
    local["labels"] = json!(["bug"]);
    h.add_pair(1, &fields("Old"), &local).await;
    h.github.edit_issue(1, |issue| {
        issue.title = "Renamed".into();
        issue.labels.push("docs".into());
    });
    let (reading, send) = h.github.pause_next_call();
    let edit = async {
        let patch = json!({ "body": "Mine2", "labels": [] });
        let resume = edit_during_update(&h, reading, send, patch).await;
        resume.send(()).unwrap();
    };

    let (run, ()) = tokio::join!(h.sync(), edit);

    assert_eq!(run["pairsReconciled"], 1);
    let task = &h.get("/todos").await["todos"][0];
    assert_eq!(task["body"], "Mine2");
    assert_eq!(task["labels"], json!(["docs"]));
    assert_eq!(task["title"], "Renamed");
    h.github.edit_issue(1, |issue| {
        assert_eq!(issue.body, "Mine2");
        assert_eq!(issue.labels, ["docs"]);
    });
    assert_eq!(h.get("/github/report").await["report"]["rows"], json!([]));
}

async fn interrupted_retry() -> Harness {
    let h = Harness::new().await;
    h.link().await;
    h.add_pair(1, &fields("Old"), &fields("Old")).await;
    let first = json!({ "body": "Mine1", "labels": ["bug"] });
    assert_eq!(h.call("PATCH /todos/t1", first).await.0, StatusCode::OK);
    h.github.edit_issue(1, |issue| {
        issue.body = "Theirs".into();
        issue.title = "Renamed".into();
    });
    let (reading, send) = h.github.pause_next_call();
    let edit = async {
        let patch = json!({ "title": "Mine", "body": "Mine2", "labels": [] });
        let resume = edit_during_update(&h, reading, send, patch).await;
        let (retrying, hold) = h.github.pause_next_call();
        resume.send(()).unwrap();
        retrying.await.unwrap();
        hold
    };
    tokio::select! {
        run = h.sync() => panic!("expected a retry: {run}"),
        _hold = edit => {}
    }
    h
}

#[tokio::test]
async fn edits_during_update_survive_an_interrupted_retry() {
    let h = interrupted_retry().await;
    let report = h.get("/github/report").await["report"].take();
    assert_eq!(report["rows"].as_array().unwrap().len(), 1);
    assert_eq!(report["rows"][0]["replacedValue"], "Theirs");
    assert_eq!(report["pairsReconciled"], 0);
    h.sync().await;
    let task = &h.get("/todos").await["todos"][0];
    assert_eq!(task["title"], "Mine");
    assert_eq!(task["labels"], json!([]));
    assert_eq!(task["body"], "Mine2");
    h.github
        .edit_issue(1, |issue| assert_eq!(issue.title, "Mine"));
    let report = h.get("/github/report").await["report"].take();
    assert_eq!(report["rows"][0]["replacedValue"], "Renamed");
    assert_eq!(report["rows"][0]["winningValue"], "Mine");
    assert_eq!(report["rows"].as_array().unwrap().len(), 1);

    let next = json!({ "title": "Mine again" });
    assert_eq!(h.call("PATCH /todos/t1", next).await.0, StatusCode::OK);
    assert_eq!(h.sync().await["overwrites"], 0);
}

#[tokio::test]
async fn a_new_pair_does_not_inherit_a_pending_overwrite() {
    for unlink in [false, true] {
        let h = interrupted_retry().await;
        if unlink {
            h.unlink().await;
            h.link().await;
        } else {
            let (status, _) = h.call("DELETE /github/pairs/t1", Value::Null).await;
            assert_eq!(status, StatusCode::NO_CONTENT);
        }
        let body = json!({ "projectId": h.project, "todoId": "t1" });
        assert_eq!(h.call("POST /github/publish", body).await.0, StatusCode::OK);
        let patch = json!({ "title": "New title" });
        assert_eq!(h.call("PATCH /todos/t1", patch).await.0, StatusCode::OK);
        assert_eq!(h.sync().await["overwrites"], 0, "unlink: {unlink}");
        h.github
            .edit_issue(2, |issue| assert_eq!(issue.title, "New title"));
    }
}

#[tokio::test]
async fn sending_a_title_does_not_make_an_older_github_body_win() {
    let later = "2099-01-02T00:00:00Z";
    let same_second = "2099-01-01T00:00:00Z";
    for (name, at, remote, winner, replaced) in [
        ("later issue timestamp", later, "Theirs", "Mine2", "Theirs"),
        ("same second", same_second, "Theirs", "Mine2", "Theirs"),
        ("new GitHub edit", same_second, "Newer", "Newer", "Mine2"),
    ] {
        let h = edited(1).await;
        h.github.edit_issue(1, |issue| issue.body = "Theirs".into());
        let (reading, send) = h.github.pause_next_call();
        let edit = async {
            let patch = json!({ "body": "Mine2" });
            let resume = edit_during_update(&h, reading, send, patch).await;
            h.sql(
                "UPDATE github_touch SET changed_at = '2099-01-01T00:00:00.500Z'
                 WHERE todo_id = 't1' AND field = 'body'",
                &[],
            )
            .await;
            h.github.edit_issue(1, |issue| {
                issue.updated_at = at.into();
                issue.body = remote.into();
            });
            resume.send(()).unwrap();
        };

        let (run, ()) = tokio::join!(h.sync(), edit);

        assert_eq!(run["pairsReconciled"], 1, "{name}");
        assert_eq!(h.get("/todos").await["todos"][0]["body"], winner, "{name}");
        h.github.edit_issue(1, |issue| {
            assert_eq!(issue.title, "New", "{name}");
            assert_eq!(issue.body, winner, "{name}");
        });
        let report = h.get("/github/report").await["report"].take();
        assert_eq!(report["rows"][0]["replacedValue"], replaced, "{name}");
        assert_eq!(report["rows"][0]["winningValue"], winner, "{name}");
    }
}

#[tokio::test]
async fn sending_labels_preserves_later_local_edits_when_github_has_no_field_times() {
    check_label_upload(None).await;
}

#[tokio::test]
async fn a_failed_retry_reports_nothing_until_github_accepts_the_overwrite() {
    check_label_upload(Some(GitHubPortError::Request {
        status: 503,
        message: "Unavailable".into(),
    }))
    .await;
}

async fn check_label_upload(error: Option<GitHubPortError>) {
    let h = Harness::new().await;
    h.link().await;
    let mut local = fields("Old");
    local["labels"] = json!(["bug"]);
    h.add_pair(1, &fields("Old"), &local).await;
    h.github.edit_issue(1, |issue| {
        issue.title = "Theirs".into();
        issue.body = "Remote text".into();
        issue.state = IssueState::Closed;
        issue.state_reason = Some(StateReason::Completed);
    });
    let (reading, send) = h.github.pause_next_call();
    let edit = async {
        let patch = json!({
            "title": "Mine", "body": "My text", "status": "done", "resolution": "duplicate"
        });
        let resume = edit_during_update(&h, reading, send, patch).await;
        if let Some(error) = error.clone() {
            h.github.fail_next_update(error);
        }
        resume.send(()).unwrap();
    };

    let (mut run, ()) = tokio::join!(h.sync(), edit);

    if error.is_some() {
        assert_eq!(run["pairsReconciled"], 0);
        assert_eq!(h.get("/github/report").await["report"]["rows"], json!([]));
        run = h.sync().await;
    }
    assert_eq!(run["pairsReconciled"], 1);
    check_overwrites(&h).await;
}

async fn check_overwrites(h: &Harness) {
    let task = &h.get("/todos").await["todos"][0];
    assert_eq!(task["title"], "Mine");
    assert_eq!(task["body"], "My text");
    assert_eq!(task["resolution"], "duplicate");
    h.github.edit_issue(1, |issue| {
        assert_eq!(issue.title, "Mine");
        assert_eq!(issue.body, "My text");
        assert_eq!(issue.state_reason, Some(StateReason::Duplicate));
        assert_eq!(issue.labels, ["bug"]);
    });
    let report = h.get("/github/report").await["report"].take();
    let rows = report["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 3);
    for (field, replaced, winning) in [
        ("title", "Theirs", "Mine"),
        ("body", "Remote text", "My text"),
        ("state", "closed", "done (duplicate)"),
    ] {
        let row = rows.iter().find(|row| row["field"] == field).unwrap();
        assert_eq!(row["replacedValue"], replaced, "{field}");
        assert_eq!(row["winningValue"], winning, "{field}");
    }
}
