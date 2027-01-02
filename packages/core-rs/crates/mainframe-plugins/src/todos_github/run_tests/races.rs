use super::*;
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

async fn edit_during_update(h: &Harness, reading: Receiver<()>, send: Sender<()>) -> Sender<()> {
    reading.await.unwrap();
    let (writing, resume) = h.github.pause_next_call();
    send.send(()).unwrap();
    writing.await.unwrap();
    let patch = json!({ "body": "Mine2", "labels": [] });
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
        let resume = edit_during_update(&h, reading, send).await;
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

#[tokio::test]
async fn edits_during_update_survive_an_interrupted_retry() {
    let h = Harness::new().await;
    h.link().await;
    h.add_pair(1, &fields("Old"), &fields("Old")).await;
    let first = json!({ "body": "Mine1", "labels": ["bug"] });
    assert_eq!(h.call("PATCH /todos/t1", first).await.0, StatusCode::OK);
    h.github.edit_issue(1, |issue| issue.body = "Theirs".into());
    let (reading, send) = h.github.pause_next_call();
    let edit = async {
        let resume = edit_during_update(&h, reading, send).await;
        let (retrying, hold) = h.github.pause_next_call();
        resume.send(()).unwrap();
        retrying.await.unwrap();
        hold
    };
    tokio::select! {
        run = h.sync() => panic!("expected a retry: {run}"),
        _hold = edit => {}
    }
    let report = h.get("/github/report").await["report"].take();
    assert_eq!(report["rows"][0]["replacedValue"], "Theirs");
    assert_eq!(report["pairsReconciled"], 0);
    h.sync().await;
    let task = &h.get("/todos").await["todos"][0];
    assert_eq!(task["labels"], json!([]));
    assert_eq!(task["body"], "Mine2");
}
