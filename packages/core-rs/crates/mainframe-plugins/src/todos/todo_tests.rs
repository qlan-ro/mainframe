//! Todos through the plugin's routes: the wire shape, edits and moves with
//! their notifications, and rows other tools wrote.

use axum::http::StatusCode;
use mainframe_types::settings_kv::SettingsKv as _;
use serde_json::{Value, json};

use crate::test_support::Harness;

fn path(todo: &Value) -> String {
    format!("/todos/{}", todo["id"].as_str().unwrap())
}

fn notifications(h: &Harness) -> Vec<Value> {
    let mut events = std::mem::take(&mut *h.events.lock().unwrap());
    events.retain(|event| event["type"] == "plugin.notification");
    events
}

/// The wire object is the raw row: snake_case columns, and unset fields that a
/// client may leave out or send as null.
#[tokio::test]
async fn a_todo_reads_back_as_its_row_numbered_per_project() {
    let h = Harness::new().await;
    let full = json!({
        "title": "Golden", "body": "Body", "status": "in_progress", "type": "bug",
        "priority": "high", "labels": ["a"], "assignees": ["me"], "milestone": "v1",
        "dependencies": [7],
    });
    let defaults = json!({
        "title": "Bare", "body": "", "status": "open", "type": "feature", "priority": "medium",
        "labels": [], "assignees": [], "milestone": null, "dependencies": [],
    });
    let nulls = json!({
        "title": "Bare", "body": null, "status": null, "type": null, "priority": null,
        "labels": null, "assignees": null, "milestone": null, "dependencies": null,
    });
    let mut created = vec![];
    for (number, (sent, stored)) in (1..).zip([
        (full.clone(), full),
        (json!({ "title": "Bare" }), defaults.clone()),
        (nulls, defaults),
    ]) {
        let todo = h.create_todo(sent).await;
        let mut row = stored;
        row["id"] = json!(todo["id"].as_str().unwrap());
        row["number"] = json!(number);
        row["project_id"] = json!(h.project);
        row["order_index"] = json!(0.0);
        row["resolution"] = Value::Null;
        row["created_at"] = json!(todo["created_at"].as_str().unwrap());
        row["updated_at"] = todo["created_at"].clone();
        assert_eq!(todo, row);
        created.push(todo);
    }

    let mut listed = h.get("/todos").await["todos"].take();
    let listed = listed.as_array_mut().unwrap();
    listed.sort_by_key(|todo| todo["number"].as_i64());
    assert_eq!(*listed, created);
}

#[tokio::test]
async fn bad_requests_and_unknown_todos_are_refused_with_the_wire_errors() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let link = |owner: &str, repo: &str| {
        json!({
            "projectId": "p1", "owner": owner, "repo": repo,
            "remoteName": "origin", "credentialLabel": "github",
        })
    };
    let (refused, missing) = (StatusCode::BAD_REQUEST, StatusCode::NOT_FOUND);
    let bad_repo = "owner and repo must be a valid GitHub owner/repo";
    for (request, body, status, error) in [
        ("GET /todos", Value::Null, refused, "projectId required"),
        (
            "POST /todos",
            json!({ "projectId": "p1" }),
            refused,
            "Invalid input",
        ),
        (
            "POST /todos",
            json!({ "projectId": "p1", "title": "x", "status": "bogus" }),
            refused,
            "Invalid input",
        ),
        (
            "POST /todos",
            json!({ "projectId": "p1", "title": "x", "labels": ["ok", 1] }),
            refused,
            "Invalid input",
        ),
        (
            "PATCH TODO",
            json!({ "title": "" }),
            refused,
            "Invalid input",
        ),
        ("PATCH TODO", json!({ "body": 5 }), refused, "Invalid input"),
        (
            "PATCH TODO",
            json!({ "status": "blocked" }),
            refused,
            "Invalid input",
        ),
        (
            "PATCH TODO",
            json!({ "priority": "urgent" }),
            refused,
            "Invalid input",
        ),
        (
            "PATCH TODO",
            json!({ "labels": "x" }),
            refused,
            "Invalid input",
        ),
        (
            "PATCH TODO",
            json!({ "dependencies": [1.5] }),
            refused,
            "Invalid input",
        ),
        (
            "PATCH /todos/missing",
            json!({ "title": "x" }),
            missing,
            "Not found",
        ),
        (
            "PATCH TODO/move",
            json!({ "status": "blocked" }),
            refused,
            "Invalid status",
        ),
        (
            "PATCH /todos/missing/move",
            json!({ "status": "done" }),
            missing,
            "Not found",
        ),
        (
            "POST TODO/start-session",
            json!({}),
            refused,
            "projectId required",
        ),
        (
            "POST /todos/missing/start-session",
            json!({ "projectId": "p1" }),
            missing,
            "Not found",
        ),
        (
            "POST TODO/attachments",
            json!({ "data": "eA==" }),
            refused,
            "Invalid input",
        ),
        (
            "POST TODO/attachments",
            json!({ "filename": "x.txt" }),
            refused,
            "Invalid input",
        ),
        (
            "GET /github/link",
            Value::Null,
            refused,
            "projectId required",
        ),
        (
            "PUT /github/link",
            json!("not an object"),
            refused,
            "projectId required",
        ),
        (
            "PUT /github/link",
            link("acme/../etc", "widgets"),
            refused,
            bad_repo,
        ),
        (
            "PUT /github/link",
            link("acme", "widgets; rm -rf /"),
            refused,
            bad_repo,
        ),
        (
            "POST /github/import",
            json!({ "projectId": "p1", "issueNumbers": "not an array" }),
            refused,
            "issueNumbers must be an array of numbers",
        ),
    ] {
        let answer = h
            .call(&request.replace("TODO", &path(&todo)), body.clone())
            .await;
        assert_eq!(
            answer,
            (status, json!({ "error": error })),
            "{request} {body}"
        );
    }
    assert_eq!(h.get("/todos").await["todos"], json!([todo]));
}

#[tokio::test]
async fn a_patch_keeps_null_fields_and_announces_only_a_status_change() {
    let h = Harness::new().await;
    let todo = h
        .create_todo(json!({ "title": "T", "labels": ["keep"], "milestone": "m1" }))
        .await;
    let request = format!("PATCH {}", path(&todo));
    let patch = |body: Value| h.call(&request, body);

    let body = json!({ "title": "Renamed", "labels": null, "milestone": null });
    let (_, patched) = patch(body).await;
    let mut expected = todo;
    expected["title"] = json!("Renamed");
    expected["updated_at"] = patched["todo"]["updated_at"].clone();
    assert_eq!(patched, json!({ "todo": expected }));
    assert_eq!(notifications(&h), [Value::Null; 0]);

    let (_, patched) = patch(json!({ "title": null, "status": "in_progress" })).await;
    assert_eq!(patched["todo"]["title"], "Renamed");
    assert_eq!(patched["todo"]["status"], "in_progress");
    let moved = json!({
        "type": "plugin.notification", "pluginId": "todos", "title": "#1 Renamed",
        "body": "Moved to In Progress", "level": "success",
    });
    assert_eq!(notifications(&h), [moved]);

    let off = r#"{ "other": { "plugin": false } }"#;
    h.host
        .settings
        .set("general", "notifications", off)
        .await
        .unwrap();
    patch(json!({ "status": "done" })).await;
    assert_eq!(
        notifications(&h),
        [Value::Null; 0],
        "plugin notifications are off"
    );
}

#[tokio::test]
async fn finishing_a_todo_warns_about_its_open_dependencies() {
    let h = Harness::new().await;
    h.create_todo(json!({ "title": "Dep" })).await;
    let fields = json!({ "title": "Main", "dependencies": [1] });
    for (number, route) in [(2, "/move"), (3, "")] {
        let todo = h.create_todo(fields.clone()).await;
        let request = format!("PATCH {}{route}", path(&todo));
        let (status, moved) = h.call(&request, json!({ "status": "done" })).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(moved["todo"]["status"], "done");
        let warning = json!({
            "type": "plugin.notification", "pluginId": "todos", "body": "#1 Dep",
            "title": format!("#{number} Main has open dependencies"), "level": "warning",
        });
        assert_eq!(notifications(&h).pop(), Some(warning), "{route}");
    }
}

/// The `todos` skill and lane scripts write `mainframe.db` directly.
#[tokio::test]
async fn values_other_tools_stored_neither_hide_todos_nor_get_rewritten() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let odd = "UPDATE todos SET status = 'blocked', type = 'chore', priority = 'p0', labels = ?";
    // Double-encoded JSON was seen in production. One entry that is not a
    // string is dropped alone: an empty list would sync as "labels removed".
    for (stored, read) in [
        (r#"[\"a\",\"b\"]"#, json!([])),
        (r#"["bug",1]"#, json!(["bug"])),
    ] {
        h.sql(odd, &[stored]).await;
        let listed = h.get("/todos").await["todos"][0].take();
        assert_eq!(listed["labels"], read, "{stored}");
        assert_eq!(listed["status"], "blocked");
        assert_eq!(listed["type"], "chore");
        assert_eq!(listed["priority"], "p0");

        let request = format!("PATCH {}", path(&todo));
        let (_, saved) = h.call(&request, json!({ "title": "Renamed" })).await;
        assert_eq!(saved["todo"]["status"], "blocked");
        let row = "SELECT json_array(status, type, priority, labels) FROM todos";
        assert_eq!(
            h.sql(row, &[]).await,
            [json!(["blocked", "chore", "p0", stored])]
        );
    }
}
