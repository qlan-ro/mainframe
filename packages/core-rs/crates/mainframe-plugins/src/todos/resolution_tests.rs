//! Why a task was closed, through the routes and for tools that write the
//! table themselves, and creates that are sent twice.

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::github_port::{IssueState, StateReason};
use crate::test_support::Harness;

async fn send(h: &Harness, method: &str, todo: &Value, body: Value) -> (StatusCode, Value) {
    let id = todo["id"].as_str().unwrap();
    let request = match method {
        "MOVE" => format!("PATCH /todos/{id}/move"),
        _ => format!("PATCH /todos/{id}"),
    };
    let (status, mut answer) = h.call(&request, body).await;
    (status, answer["todo"].take())
}

#[tokio::test]
async fn a_create_sent_twice_returns_the_first_task() {
    let h = Harness::new().await;
    let create = |project: &str, title: &str| {
        let body = json!({ "projectId": project, "title": title, "requestId": "r1" });
        h.call("POST /todos", body)
    };
    let (status, first) = create(&h.project, "Once").await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(
        create(&h.project, "Edited since").await,
        (StatusCode::OK, first)
    );
    assert_eq!(create("other", "Elsewhere").await.0, StatusCode::CREATED);
    let todos = h.get("/todos").await["todos"].take();
    assert_eq!(todos.as_array().unwrap().len(), 1);

    let blank = json!({ "projectId": h.project, "title": "T", "requestId": " " });
    let (status, _) = h.call("POST /todos", blank).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn a_done_task_says_why_it_closed_until_it_is_reopened() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T", "type": "bug" })).await;
    assert_eq!(todo["resolution"], Value::Null);
    let steps = [
        (
            "MOVE",
            json!({ "status": "done", "resolution": "wont_fix" }),
            json!("wont_fix"),
        ),
        ("PATCH", json!({ "title": "Renamed" }), json!("wont_fix")),
        (
            "PATCH",
            json!({ "resolution": "duplicate" }),
            json!("duplicate"),
        ),
        ("PATCH", json!({ "resolution": null }), Value::Null),
        (
            "PATCH",
            json!({ "resolution": "invalid" }),
            json!("invalid"),
        ),
        ("MOVE", json!({ "status": "in_progress" }), Value::Null),
        ("MOVE", json!({ "status": "done" }), Value::Null),
    ];
    for (method, body, expected) in steps {
        let (status, changed) = send(&h, method, &todo, body.clone()).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let read = json!([changed["resolution"], changed["type"]]);
        assert_eq!(read, json!([expected, "bug"]), "{body}");
    }

    let refused = [
        ("PATCH", json!({ "resolution": "bored" })),
        (
            "PATCH",
            json!({ "status": "open", "resolution": "invalid" }),
        ),
        ("MOVE", json!({ "status": "open", "resolution": "invalid" })),
    ];
    for (method, body) in refused {
        let (status, _) = send(&h, method, &todo, body.clone()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    }
}

/// Tools close and reopen tasks with `sqlite3`, setting `status` alone, and
/// still know the reasons as types.
#[tokio::test]
async fn a_tool_that_writes_only_the_old_columns_keeps_the_reason_right() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let id = todo["id"].as_str().unwrap();
    let writes = [
        ("status = 'done'", json!(["done", null, "feature"])),
        ("type = 'wont_fix'", json!(["done", "wont_fix", "feature"])),
        ("status = 'open'", json!(["open", null, "feature"])),
        ("type = 'duplicate'", json!(["open", null, "duplicate"])),
        ("status = 'done'", json!(["done", "duplicate", "feature"])),
        ("type = 'invalid'", json!(["done", "invalid", "feature"])),
        (
            "status = 'in_progress'",
            json!(["in_progress", null, "feature"]),
        ),
        (
            "type = 'duplicate'",
            json!(["in_progress", null, "duplicate"]),
        ),
        (
            "status = 'done', resolution = 'wont_fix'",
            json!(["done", "wont_fix", "feature"]),
        ),
    ];
    for (write, expected) in writes {
        h.sql(&format!("UPDATE todos SET {write} WHERE id = ?1"), &[id])
            .await;
        let read = "SELECT json_array(status, resolution, type) FROM todos";
        assert_eq!(h.sql(read, &[]).await, [expected], "{write}");
    }
}

/// The last release's database with open task `t`, whose type is `duplicate`.
async fn upgraded_duplicate() -> Harness {
    let dir = std::sync::Arc::new(tempfile::tempdir().unwrap());
    let db = rusqlite::Connection::open(dir.path().join("mainframe.db")).unwrap();
    mainframe_db::migrations::run_migrations(&db, 88).unwrap();
    db.execute_batch(
        "INSERT INTO todos (id, number, project_id, title, type, created_at, updated_at)
         VALUES ('t', 1, 'P', 'T', 'duplicate', 'c', 'c')",
    )
    .unwrap();
    drop(db);
    let mut h = Harness::open(dir, &[mainframe_types::plugin::PluginCapability::Storage])
        .await
        .unwrap();
    h.project = "P".into();
    h
}

#[tokio::test]
async fn completing_an_old_duplicate_makes_it_done_and_choosing_duplicate_still_works() {
    let duplicate = json!("duplicate");
    let cases = [
        ("MOVE", json!({ "status": "done" }), Value::Null),
        (
            "MOVE",
            json!({ "status": "done", "resolution": null }),
            Value::Null,
        ),
        ("PATCH", json!({ "status": "done" }), Value::Null),
        (
            "PATCH",
            json!({ "status": "done", "resolution": null, "type": "duplicate" }),
            Value::Null,
        ),
        (
            "MOVE",
            json!({ "status": "done", "resolution": "duplicate" }),
            duplicate.clone(),
        ),
        (
            "PATCH",
            json!({ "status": "done", "type": "duplicate" }),
            duplicate,
        ),
    ];
    for (method, body, expected) in cases {
        let h = upgraded_duplicate().await;
        let (status, task) = send(&h, method, &json!({ "id": "t" }), body.clone()).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let read = json!([task["status"], task["resolution"], task["type"]]);
        assert_eq!(read, json!(["done", expected, "feature"]), "{body}");
    }
}

#[tokio::test]
async fn a_completed_issue_makes_an_old_duplicate_done_and_the_next_sync_sends_nothing() {
    for (reason, expected) in [
        (StateReason::Completed, Value::Null),
        (StateReason::Duplicate, json!("duplicate")),
    ] {
        let h = Harness::new().await;
        h.link().await;
        let open = json!({ "title": "T", "body": "", "state": "open", "labels": [] });
        h.add_pair(1, &open, &open).await;
        h.sql("UPDATE todos SET type = 'duplicate'", &[]).await;
        h.github.edit_issue(1, |issue| {
            (issue.state, issue.state_reason) = (IssueState::Closed, Some(reason));
        });
        for _ in 0..2 {
            h.sync().await;
            let task = h.get("/todos").await["todos"][0].take();
            let read = json!([task["status"], task["resolution"], task["type"]]);
            assert_eq!(read, json!(["done", expected, "feature"]));
        }
        let calls = h.github.take_calls();
        assert!(calls.iter().all(|call| call[0] != "update"), "{calls:?}");
    }
}

#[tokio::test]
async fn a_stale_form_cannot_replace_a_field_edited_elsewhere() {
    let h = Harness::new().await;
    let task = h.create_todo(json!({"title":"T", "body":"Original"})).await;
    let save = |input| send(&h, "PATCH", &task, input);
    let (_, changed) = save(json!({"body":"Newer", "labels":["new"]})).await;
    let stale = json!({"body":"Draft", "priority":"high", "expected":{"body":"Original","priority":"medium"}});
    assert_eq!(save(stale).await.0, StatusCode::CONFLICT);
    assert_eq!(h.get("/todos").await["todos"][0], changed);

    let confirmed = json!({"body":"Draft", "expected":{"body":"Newer"}});
    let (status, saved) = save(confirmed).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(saved["body"], "Draft");
    assert_eq!(saved["labels"], json!(["new"]));
}
