//! The project link and its pairs: linking, importing, publishing, unpairing
//! and deleting a paired task.

use axum::http::StatusCode;
use serde_json::{Value, json};
use tokio::sync::oneshot::{Receiver, Sender};

use super::fake_github::{CREDENTIAL, OWNER, REPO, issue_url};
use crate::github_port::GitHubPortError;
use crate::test_support::Harness;

const BASELINES: &str = "SELECT json_array(base_title, base_body, base_state, json(base_labels))
    FROM github_pairs ORDER BY issue_number";

#[tokio::test]
async fn a_link_is_created_once_and_unlinking_removes_everything_but_the_tasks() {
    let h = Harness::new().await;
    let unlinked = json!({
        "link": null, "running": false, "latestRunId": null,
        "workflowLabels": {
            "prefixes": ["route:", "gate:", "approved:", "rework:", "pipeline:", "pr:", "wayfinder:"],
            "labels": [
                "needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix",
                "parked", "dispatched",
            ],
        },
    });
    assert_eq!(h.get("/github/link").await, unlinked);

    let body = json!({
        "projectId": h.project, "owner": OWNER, "repo": REPO,
        "remoteName": "origin", "credentialLabel": CREDENTIAL,
    });
    let mut link = body.clone();
    link["lastSyncedAt"] = Value::Null;
    let created = h.call("PUT /github/link", body.clone()).await;
    assert_eq!(created, (StatusCode::OK, json!({ "link": link })));
    assert_eq!(
        h.call("PUT /github/link", body).await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(h.get("/github/link").await["link"], link);

    let fields = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
    h.add_pair(1, &fields, &fields).await;
    let run = h.sync().await;
    let synced = h.get("/github/link").await;
    assert_eq!(synced["link"]["lastSyncedAt"], run["finishedAt"]);
    assert_eq!(synced["latestRunId"], run["runId"]);

    h.unlink().await;
    assert_eq!(h.get("/github/link").await, unlinked);
    assert_eq!(h.get("/github/pairs").await, json!({ "pairs": [] }));
    assert_eq!(h.get("/github/report").await, json!({ "report": null }));
    assert_eq!(h.get("/todos").await["todos"][0]["title"], "T");
}

#[tokio::test]
async fn import_creates_one_task_per_issue_and_skips_the_rest_with_a_reason() {
    let h = Harness::new().await;
    h.link().await;
    let labels = json!(["bug", "route:frontend"]);
    let issue = json!({ "title": "Crash", "body": "Steps", "state": "open", "labels": labels });
    h.github.put_issue(10, &issue);
    h.github.fail_issue(11, &GitHubPortError::NotFound);
    let import = |numbers: Value| {
        let body = json!({ "projectId": h.project, "issueNumbers": numbers });
        h.call("POST /github/import", body)
    };

    let (_, result) = import(json!([10, 11, 0, -3])).await;

    let todos = h.get("/todos").await["todos"].take();
    let todo = &todos[0];
    assert_eq!(
        result,
        json!({
            "imported": [{ "issueNumber": 10, "todoId": todo["id"], "todoNumber": 1 }],
            "skipped": [
                { "issueNumber": 11, "reason": "not found" },
                { "issueNumber": 0, "reason": "not an issue number" },
                { "issueNumber": -3, "reason": "not an issue number" },
            ],
        })
    );
    let task = json!([todo["title"], todo["body"], todo["status"], todo["labels"]]);
    assert_eq!(task, json!(["Crash", "Steps", "open", ["bug"]]));
    assert_eq!(h.sql(BASELINES, &[]).await, [task]);
    assert_eq!(
        h.github.take_calls(),
        [json!(["get", 10]), json!(["get", 11])]
    );

    let (_, again) = import(json!([10])).await;
    let skipped = json!([{ "issueNumber": 10, "reason": "already imported" }]);
    assert_eq!(again, json!({ "imported": [], "skipped": skipped }));
    assert_eq!(h.get("/todos").await["todos"], todos);

    h.github.put_issue(
        11,
        &json!({ "title": "New", "body": "", "state": "open", "labels": [] }),
    );
    assert_eq!(
        h.get("/github/issues").await["issues"],
        json!([
            { "number": 10, "title": "Crash", "labels": labels, "pairedTodoNumber": 1 },
            { "number": 11, "title": "New", "labels": [], "pairedTodoNumber": null },
        ])
    );
}

#[tokio::test]
async fn publish_creates_the_issue_once_and_unpairing_leaves_both_sides() {
    let h = Harness::new().await;
    h.link().await;
    let labels = json!(["bug", "route:frontend"]);
    let publish = |todo: &Value| {
        let body = json!({ "projectId": h.project, "todoId": todo["id"] });
        h.call("POST /github/publish", body)
    };
    for (number, status, baseline) in [(1, "open", "open"), (2, "done", "closed")] {
        let source = json!({ "chatId": "c1", "messageId": "m1", "title": "Private words" });
        let fields = json!({ "title": status, "body": "B", "status": status, "labels": labels, "source": source });
        let todo = h.create_todo(fields).await;

        assert_eq!(todo["source"], source);
        let (_, published) = publish(&todo).await;

        let pair = json!({
            "todoId": todo["id"], "todoNumber": number, "issueNumber": number,
            "issueUrl": issue_url(number), "pairState": "clean", "stateReason": null,
        });
        assert_eq!(published, json!({ "pair": pair }));
        let input = json!({ "title": status, "body": "B", "labels": ["bug"] });
        let mut calls = vec![json!(["create", number, input])];
        if status == "done" {
            let patch = json!({ "state": "closed", "state_reason": "completed" });
            calls.push(json!(["update", number, patch]));
        }
        assert_eq!(h.github.take_calls(), calls, "{status}");
        let stored = h.sql(BASELINES, &[]).await.pop();
        assert_eq!(stored, Some(json!([status, "B", baseline, ["bug"]])));

        assert_eq!(publish(&todo).await.0, StatusCode::CONFLICT, "{status}");
        let unpair = format!("DELETE /github/pairs/{}", todo["id"].as_str().unwrap());
        assert_eq!(h.call(&unpair, Value::Null).await.0, StatusCode::NO_CONTENT);
        assert_eq!(h.get("/github/pairs").await, json!({ "pairs": [] }));
        let todos = h.get("/todos").await["todos"].take();
        assert!(
            todos.as_array().unwrap().contains(&todo),
            "{status}: the task is unchanged"
        );
        assert_eq!(
            h.github.take_calls(),
            [Value::Null; 0],
            "{status}: GitHub is left alone"
        );
    }
}

/// A missing credential has to read as itself, not as a server bug.
#[tokio::test]
async fn a_github_auth_failure_reaches_the_user_as_text() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    h.github
        .fail_everything(GitHubPortError::Auth("no credential".into()));
    let error = json!({ "error": "authentication failed: no credential" });
    for request in [
        format!("GET /github/issues?projectId={}", h.project),
        "POST /github/publish".to_string(),
    ] {
        let body = json!({ "projectId": h.project, "todoId": todo["id"] });
        let answer = h.call(&request, body).await;
        assert_eq!(
            answer,
            (StatusCode::SERVICE_UNAVAILABLE, error.clone()),
            "{request}"
        );
    }
}

#[tokio::test]
async fn a_task_is_not_kept_when_the_rows_written_with_it_fail() {
    let h = Harness::new().await;
    h.link().await;
    h.github.put_issue(
        1,
        &json!({ "title": "T", "body": "B", "state": "open", "labels": [] }),
    );
    let import = || {
        let body = json!({ "projectId": h.project, "issueNumbers": [1] });
        h.call("POST /github/import", body)
    };
    let (reached, resume) = h.github.pause_next_call();
    let overtake = async {
        reached.await.unwrap();
        let first = import().await;
        resume.send(()).unwrap();
        first
    };
    let ((_, late), (_, first)) = tokio::join!(import(), overtake);
    assert_eq!(first["imported"][0]["todoNumber"], 1);
    assert_eq!(late["imported"], json!([]), "an issue pairs with one task");
    assert_eq!(late["skipped"][0]["issueNumber"], 1);
    let todos = h.get("/todos").await;
    assert_eq!(todos["todos"].as_array().unwrap().len(), 1);

    let trigger = "CREATE TRIGGER fail_stamps BEFORE INSERT ON github_touch
        BEGIN SELECT RAISE(ABORT, 'injected failure'); END";
    h.sql(trigger, &[]).await;
    let body = json!({ "projectId": h.project, "title": "T" });
    let failed = h.call("POST /todos", body).await;
    let error = json!({ "error": "Internal error" });
    assert_eq!(failed, (StatusCode::INTERNAL_SERVER_ERROR, error));
    assert_eq!(h.get("/todos").await, todos);
}

/// A pair of the old repository would sync with the same issue number in the next one.
#[tokio::test]
async fn an_import_or_publish_that_outlives_its_link_pairs_nothing() {
    for relink in [false, true] {
        let h = Harness::new().await;
        h.link().await;
        let issue = json!({ "title": "T", "body": "B", "state": "open", "labels": [] });
        h.github.put_issue(1, &issue);
        let replace_link = async |reached: Receiver<()>, resume: Sender<()>| {
            reached.await.unwrap();
            h.unlink().await;
            if relink {
                h.link().await;
            }
            resume.send(()).unwrap();
        };

        let (reached, resume) = h.github.pause_next_call();
        let body = json!({ "projectId": h.project, "issueNumbers": [1] });
        let import = h.call("POST /github/import", body);
        let ((_, result), ()) = tokio::join!(import, replace_link(reached, resume));

        let reason = "the repository was unlinked during the import";
        let skipped = json!([{ "issueNumber": 1, "reason": reason }]);
        assert_eq!(result, json!({ "imported": [], "skipped": skipped }));
        assert_eq!(h.get("/todos").await, json!({ "todos": [] }));

        if !relink {
            h.link().await;
        }
        let todo = h.create_todo(json!({ "title": "T" })).await;
        let (reached, resume) = h.github.pause_next_call();
        let body = json!({ "projectId": h.project, "todoId": todo["id"] });
        let publish = h.call("POST /github/publish", body);
        let ((status, _), ()) = tokio::join!(publish, replace_link(reached, resume));

        assert_eq!(status, StatusCode::NOT_FOUND, "relinked: {relink}");
        assert_eq!(h.get("/github/pairs").await, json!({ "pairs": [] }));
    }
}

#[tokio::test]
async fn deleting_a_task_drops_its_pair_and_stamps_but_not_the_issue() {
    let h = Harness::new().await;
    h.link().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let body = json!({ "projectId": h.project, "todoId": todo["id"] });
    h.call("POST /github/publish", body).await;
    h.github.take_calls();
    let stamps = "SELECT json_quote(field) FROM github_touch";
    assert_eq!(h.sql(stamps, &[]).await.len(), 3);

    let delete = format!("DELETE /todos/{}", todo["id"].as_str().unwrap());
    assert_eq!(h.call(&delete, Value::Null).await.0, StatusCode::NO_CONTENT);

    assert_eq!(h.get("/todos").await, json!({ "todos": [] }));
    assert_eq!(h.sql(BASELINES, &[]).await, [Value::Null; 0]);
    assert_eq!(h.sql(stamps, &[]).await, [Value::Null; 0]);
    assert_eq!(h.github.take_calls(), [Value::Null; 0]);
    let next = h.create_todo(json!({ "title": "Next" })).await;
    assert_ne!(next["number"], todo["number"], "the number is not reused");
    assert_eq!(
        h.get("/github/pairs").await,
        json!({ "pairs": [] }),
        "the pair is not"
    );
}
