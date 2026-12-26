//! Why a task was closed, through the routes and for tools that write the
//! table themselves, and creates that are sent twice.

use axum::http::StatusCode;
use serde_json::{Value, json};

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
