//! Publishing and importing while the board, the pairs or the link change.

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::github_port::GitHubPortError;
use crate::test_support::Harness;

const PAIR: &str = "SELECT json_array(issue_number, base_state, pair_state, state_reason)
    FROM github_pairs";

#[tokio::test]
async fn a_done_task_whose_close_fails_stays_paired_and_the_next_sync_closes_it() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h
        .create_todo(json!({ "title": "T", "status": "done" }))
        .await;
    let body = json!({ "projectId": h.project, "todoId": todo["id"] });
    let down = GitHubPortError::Network("connection reset".into());
    h.github.fail_updates(Some(down));

    let (status, published) = h.call("POST /github/publish", body.clone()).await;

    assert_eq!(status, StatusCode::OK, "{published}");
    let reason = "closing the issue failed: network error: connection reset";
    assert_eq!(published["pair"]["pairState"], "errored");
    assert_eq!(published["pair"]["stateReason"], reason);
    assert_eq!(
        h.sql(PAIR, &[]).await,
        [json!([1, "open", "errored", reason])]
    );
    let again = h.call("POST /github/publish", body).await.0;
    assert_eq!(
        again,
        StatusCode::CONFLICT,
        "a retry creates no second issue"
    );

    h.github.fail_updates(None);
    h.github.take_calls();
    h.sync().await;

    let close = json!({ "state": "closed", "state_reason": "completed" });
    let updates: Vec<Value> = h.github.take_calls().into_iter().skip(1).collect();
    assert_eq!(updates, [json!(["update", 1, close])]);
    assert_eq!(
        h.sql(PAIR, &[]).await,
        [json!([1, "closed", "clean", null])]
    );
}

#[tokio::test]
async fn a_second_publish_while_the_first_runs_creates_no_second_issue() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let body = json!({ "projectId": h.project, "todoId": todo["id"] });
    let (reached, resume) = h.github.pause_next_create();
    let second = async {
        reached.await.unwrap();
        let answer = h.call("POST /github/publish", body.clone()).await;
        resume.send(()).unwrap();
        answer.0
    };

    let ((first, _), second) = tokio::join!(h.call("POST /github/publish", body.clone()), second);

    assert_eq!((first, second), (StatusCode::OK, StatusCode::CONFLICT));
    let creates = h.github.take_calls();
    assert_eq!(creates.len(), 1, "{creates:?}");
    assert_eq!(h.sql(PAIR, &[]).await, [json!([1, "open", "clean", null])]);
}

#[tokio::test]
async fn an_issue_created_for_a_task_deleted_meanwhile_is_not_paired() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let id = todo["id"].as_str().unwrap();
    let body = json!({ "projectId": h.project, "todoId": id });
    let (reached, resume) = h.github.pause_next_create();
    let delete_meanwhile = async {
        reached.await.unwrap();
        let (status, _) = h.call(&format!("DELETE /todos/{id}"), Value::Null).await;
        assert_eq!(status, StatusCode::NO_CONTENT);
        resume.send(()).unwrap();
    };

    let ((status, _), ()) = tokio::join!(h.call("POST /github/publish", body), delete_meanwhile);

    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(h.sql(PAIR, &[]).await, [Value::Null; 0]);
}

#[tokio::test]
async fn a_sync_leaves_a_task_alone_while_it_is_published() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h
        .create_todo(json!({ "title": "T", "status": "done" }))
        .await;
    let body = json!({ "projectId": h.project, "todoId": todo["id"] });
    let (reached, resume) = h.github.pause_next_update();
    let sync_meanwhile = async {
        reached.await.unwrap();
        let run = h.sync().await;
        resume.send(()).unwrap();
        run
    };

    let ((status, _), run) = tokio::join!(h.call("POST /github/publish", body), sync_meanwhile);

    assert_eq!(
        (status, run["pairsReconciled"].clone()),
        (StatusCode::OK, json!(0))
    );
    let gets = h
        .github
        .take_calls()
        .into_iter()
        .filter(|c| c[0] == "get")
        .count();
    assert_eq!(gets, 0);
    assert_eq!(
        h.sql(PAIR, &[]).await,
        [json!([1, "closed", "clean", null])]
    );
}

#[tokio::test]
async fn an_issue_read_while_the_link_changes_is_not_imported() {
    let h = Harness::new().await;
    h.link().await;
    let issue = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    h.github.put_issue(1, &issue);
    let body = json!({ "projectId": h.project, "issueNumbers": [1] });
    let (reached, resume) = h.github.pause_next_get();
    let relink_meanwhile = async {
        reached.await.unwrap();
        h.unlink().await;
        h.link().await;
        resume.send(()).unwrap();
    };

    let ((status, result), ()) =
        tokio::join!(h.call("POST /github/import", body), relink_meanwhile);

    let skipped = json!([{ "issueNumber": 1, "reason": "the project's GitHub link changed" }]);
    assert_eq!(
        (status, result["skipped"].clone()),
        (StatusCode::OK, skipped)
    );
    assert_eq!(h.get("/todos").await["todos"], json!([]));
}

#[tokio::test]
async fn a_task_unpaired_while_its_issue_closes_is_reported_unpaired() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h
        .create_todo(json!({ "title": "T", "status": "done" }))
        .await;
    let id = todo["id"].as_str().unwrap();
    let body = json!({ "projectId": h.project, "todoId": id });
    let (closing, close) = h.github.pause_next_update();
    let unpair_meanwhile = async {
        closing.await.unwrap();
        h.call(&format!("DELETE /github/pairs/{id}"), Value::Null)
            .await;
        close.send(()).unwrap();
    };

    let ((status, _), ()) = tokio::join!(h.call("POST /github/publish", body), unpair_meanwhile);

    assert_eq!(status, StatusCode::CONFLICT);
}
