//! Activation (schema migration, the storage guard) and what a todo starts or
//! stores outside its row: chats and attachments.

use std::sync::Arc;

use axum::http::StatusCode;
use mainframe_types::base64_data;
use mainframe_types::plugin::PluginCapability;
use mainframe_types::settings_kv::SettingsKv as _;
use serde_json::{Value, json};

use crate::PluginError;
use crate::attachment_context::AttachmentUpload;
use crate::test_support::Harness;

#[tokio::test]
async fn start_session_creates_the_chat_and_returns_its_first_message() {
    let h = Harness::new().await;
    let start = async |fields: Value| {
        let todo = h.create_todo(fields).await;
        let id = todo["id"].as_str().unwrap();
        let request = format!("POST /todos/{id}/start-session");
        let body = json!({ "projectId": h.project, "requestId": "start-1" });
        let (status, body) = h.call(&request, body).await;
        assert_eq!(
            (status, &body["chatId"]),
            (StatusCode::OK, &json!("chat-1"))
        );
        let (chat, plan_mode) = h.host.created.lock().unwrap().pop().unwrap();
        assert_eq!(chat.project_id, h.project);
        assert_eq!(chat.task_key, Some(format!("todo:{id}")));
        assert_eq!(chat.request_id.as_deref(), Some("start-1"));
        let runs_on = json!([chat.adapter_id, chat.model, chat.permission_mode, plan_mode]);
        (body["initialMessage"].clone(), runs_on)
    };

    let todo = json!({ "title": "Ship it", "body": "Do the thing", "labels": ["urgent"] });
    let message = "**#1 Ship it**\nType: Feature | Priority: Medium | Labels: urgent\n\n## Description\nDo the thing";
    let runs_on = json!(["claude", null, null, false]);
    assert_eq!(start(todo).await, (json!(message), runs_on));
    let events = h.events.lock().unwrap().clone();
    assert!(
        events.iter().any(|event| event["type"] == "chat.created"),
        "{events:?}"
    );

    for (category, key, value) in [
        ("general", "defaultAdapterId", "codex"),
        ("provider", "codex.defaultModel", "gpt-5"),
        ("provider", "codex.defaultMode", "yolo"),
        ("provider", "codex.defaultPlanMode", "true"),
    ] {
        h.host.settings.set(category, key, value).await.unwrap();
    }
    let todo = json!({ "title": "Main", "milestone": "v2", "dependencies": [1, 99] });
    let message = "**#2 Main**\nType: Feature | Priority: Medium | Labels: none\nMilestone: v2\nDependencies: #1 Ship it (open)";
    let runs_on = json!(["codex", "gpt-5", "yolo", true]);
    assert_eq!(start(todo).await, (json!(message), runs_on.clone()));

    let source = json!({ "chatId": "c-1", "messageId": "m:1", "title": "Refunds [late]" });
    let cleared = json!({ "title": "Plain", "milestone": "", "source": source });
    let message = "**#3 Plain**\nType: Feature | Priority: Medium | Labels: none\n\nFrom [Refunds \\[late\\]](mainframe://sessions/c-1?message=m%3A1)";
    assert_eq!(start(cleared).await, (json!(message), runs_on));
}

#[tokio::test]
async fn a_task_from_github_is_started_by_its_issue_unless_the_issue_is_gone() {
    let h = Harness::new().await;
    h.create_todo(json!({ "title": "Other" })).await;
    let todo = json!({ "title": "Quota", "body": "Counted twice", "dependencies": [1] });
    let id = h.create_todo(todo).await["id"].as_str().unwrap().to_owned();
    h.sql(
        "INSERT INTO github_pairs (todo_id, project_id, issue_number, issue_url, owner, repo,
           base_title, base_body, base_state, base_labels, base_at, created_at)
         VALUES (?1, ?2, 412, 'https://github.com/acme/web/issues/412', 'acme', 'web', '', '', 'open', '[]', '', '')",
        &[&id, &h.project],
    )
    .await;
    let start = async || {
        let request = format!("POST /todos/{id}/start-session");
        let (_, body) = h.call(&request, json!({ "projectId": h.project })).await;
        body["initialMessage"].clone()
    };
    let message = "**GitHub issue #412: Quota**\nhttps://github.com/acme/web/issues/412\nType: Feature | Priority: Medium | Labels: none\nDependencies: Mainframe task 1 Other (open)\n\n## Description\nCounted twice";
    assert_eq!(start().await, json!(message));
    h.sql(
        "UPDATE github_pairs SET pair_state = 'remotely-unlinked'",
        &[],
    )
    .await;
    let message = start().await;
    assert!(message.as_str().unwrap().starts_with("**#2 Quota**"));
}

/// A JSON upload must not be mistaken for a metadata record, and its name is
/// sanitized on disk only.
#[tokio::test]
async fn attachments_are_stored_listed_oldest_first_returned_and_deleted() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let id = todo["id"].as_str().unwrap();
    let (post, get) = (
        format!("POST /todos/{id}/attachments"),
        format!("GET /todos/{id}/attachments"),
    );
    let record = json!({
        "id": "zzzzzzzzzzzzzzzzzzzzz", "filename": "old", "mimeType": "text/plain",
        "sizeBytes": 1, "createdAt": "2020-01-01T00:00:00Z",
    });
    let data = base64_data::encode(record.to_string().as_bytes());
    let name = "../../etc/pass wd*.json";

    let upload = json!({ "filename": name, "mimeType": "application/json", "data": data });
    let (status, mut stored) = h.call(&post, upload).await;
    let meta = stored["attachment"].take();
    assert_eq!(
        (status, &meta["filename"]),
        (StatusCode::CREATED, &json!(name))
    );
    assert_eq!(meta["sizeBytes"], record.to_string().len());
    let dir = h.dir.path().join("attachments").join(id);
    let attachment = meta["id"].as_str().unwrap();
    assert!(dir.join(format!("{attachment}-pass wd_.json")).exists());

    std::fs::write(dir.join("zzzzzzzzzzzzzzzzzzzzz.json"), record.to_string()).unwrap();
    let listed = h.call(&get, Value::Null).await;
    assert_eq!(
        listed,
        (StatusCode::OK, json!({ "attachments": [record, meta] }))
    );
    let fetched = h.call(&format!("{get}/{attachment}"), Value::Null).await;
    assert_eq!(
        fetched,
        (StatusCode::OK, json!({ "data": data, "meta": meta }))
    );

    let delete = format!("DELETE /todos/{id}/attachments/{attachment}");
    assert_eq!(h.call(&delete, Value::Null).await.0, StatusCode::NO_CONTENT);
    let (_, left) = h.call(&get, Value::Null).await;
    assert_eq!(left, json!({ "attachments": [record] }));

    let empty = json!({ "filename": "empty.txt", "data": "", "sizeBytes": 7 });
    let (status, stored) = h.call(&post, empty).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(
        stored["attachment"]["sizeBytes"], 0,
        "the stored size, not the claimed one"
    );
    assert_eq!(stored["attachment"]["mimeType"], "application/octet-stream");

    let kept = h.create_todo(json!({ "title": "Kept" })).await;
    let kept = kept["id"].as_str().unwrap();
    let upload = json!({ "filename": "kept.txt", "data": "" });
    h.call(&format!("POST /todos/{kept}/attachments"), upload)
        .await;
    for _ in 0..2 {
        let deleted = h.call(&format!("DELETE /todos/{id}"), Value::Null).await;
        assert_eq!(deleted.0, StatusCode::NO_CONTENT);
    }
    assert!(!dir.exists(), "a deleted todo leaves no files");
    assert!(h.dir.path().join("attachments").join(kept).exists());
}

#[tokio::test]
async fn attachment_ids_never_leave_the_todo_directory() {
    let h = Harness::new().await;
    let store = h.ctx.attachments().unwrap();
    let upload = AttachmentUpload {
        filename: "a.txt".into(),
        mime_type: "text/plain".into(),
        data: base64_data::encode(b"a"),
    };
    let kept = store.save("todo-1", upload.clone()).await.unwrap();

    let error = store.save("../escape", upload).await.unwrap_err();
    assert_eq!(
        error.to_string(),
        "Invalid entityId path segment: \"../escape\""
    );
    assert!(!h.dir.path().join("escape").exists());
    assert!(
        store
            .list("../attachments/todo-1")
            .await
            .unwrap()
            .is_empty()
    );
    for (todo, id) in [("todo-1", "../todo-1/x"), ("todo-1/../todo-1", &kept.id)] {
        assert!(store.get(todo, id).await.unwrap().is_none(), "{todo} {id}");
    }
    for (todo, id) in [("todo-1", ".."), ("todo-1/../todo-1", &kept.id)] {
        store.delete(todo, id).await.unwrap();
    }
    assert_eq!(store.list("todo-1").await.unwrap().len(), 1);
}

/// The ad-hoc runner before schema versions left `user_version` at 0 and a
/// base table without the later columns.
#[tokio::test]
async fn a_database_without_a_schema_version_is_brought_up_to_date_once() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("plugins/todos")).unwrap();
    let legacy = rusqlite::Connection::open(dir.path().join("plugins/todos/data.db")).unwrap();
    legacy
        .execute_batch(
            "CREATE TABLE todos (
               id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
               status TEXT NOT NULL DEFAULT 'open', type TEXT NOT NULL DEFAULT 'feature',
               priority TEXT NOT NULL DEFAULT 'medium', labels TEXT NOT NULL DEFAULT '[]',
               assignees TEXT NOT NULL DEFAULT '[]', milestone TEXT,
               order_index REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
             INSERT INTO todos (id, title, created_at, updated_at) VALUES
               ('later', 'Later', '2024-02-01T00:00:00Z', '2024-02-01T00:00:00Z'),
               ('earlier', 'Earlier', '2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z');",
        )
        .unwrap();
    drop(legacy);

    let h = Harness::open(Arc::new(dir), &[PluginCapability::Storage])
        .await
        .unwrap();
    mainframe_db::DatabaseManager::open(h.dir.path().join("mainframe.db").as_path()).unwrap();

    let rows = "SELECT json_array(id, number, project_id, dependencies) FROM todos ORDER BY number";
    let expected = [
        json!(["earlier", 1, "", "[]"]),
        json!(["later", 2, "", "[]"]),
    ];
    assert_eq!(h.sql(rows, &[]).await, expected);
    let tables = "SELECT json_quote(name) FROM sqlite_master
        WHERE type = 'table' AND name LIKE 'github_%' ORDER BY name";
    let expected = [
        "github_links",
        "github_pairs",
        "github_report_rows",
        "github_runs",
        "github_touch",
    ];
    assert_eq!(h.sql(tables, &[]).await, expected);
    let version = "SELECT json_quote(user_version) FROM pragma_user_version";
    assert_eq!(
        h.sql(version, &[]).await,
        [mainframe_db::migrations::LATEST_VERSION]
    );
}

#[tokio::test]
async fn activation_without_storage_is_refused_before_a_database_exists() {
    let dir = Arc::new(tempfile::tempdir().unwrap());
    let opened = Harness::open(Arc::clone(&dir), &[PluginCapability::UiPanels]).await;
    let error = opened.err().unwrap();
    assert!(matches!(&error, PluginError::CapabilityRequired(name) if name == "storage"));
    assert_eq!(
        error.to_string(),
        "Plugin capability 'storage' is required but not declared in manifest"
    );
    assert!(!dir.path().join("mainframe.db").exists());
}
