//! The routes, through the SQLite `TodoStore`, over a database a released
//! daemon wrote: schema version 1, numbers with gaps, two projects sharing
//! numbers, dependencies, and an attachment already on disk. Every row is a
//! fixture; no real data is involved.

use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::{Json, Path, Query, State};
use axum::http::StatusCode;
use mainframe_types::plugin::PluginCapability;
use serde_json::{Value, json};

use super::attachments::{get_attachment, list_attachments};
use super::routes::{get_todos, start_session};
use super::tests::read;
use super::tests_support::{FakeHostDb, build_context};
use super::{migrations, move_todo, post_todo};
use crate::context::PluginContext;
use crate::todos_github::schema::apply_github_schema;

/// The `todos` table as schema version 1 creates it.
const RELEASED_TODOS_DDL: &str = "CREATE TABLE todos (
  id TEXT PRIMARY KEY, number INTEGER NOT NULL DEFAULT 0, project_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  type TEXT NOT NULL DEFAULT 'feature', priority TEXT NOT NULL DEFAULT 'medium',
  labels TEXT NOT NULL DEFAULT '[]', assignees TEXT NOT NULL DEFAULT '[]', milestone TEXT,
  dependencies TEXT NOT NULL DEFAULT '[]', order_index REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);";

/// Inserted out of display order. Project `p1` lost number 3; `p2` reuses
/// number 1 and owns the highest number.
const ROWS: &str = "
INSERT INTO todos VALUES ('t-open-later', 1, 'p1', 'Open later', '', 'open', 'bug', 'high',
  '[\"ui\"]', '[\"sam\"]', 'v2', '[]', 2.0, '2026-01-01T00:00:01Z', '2026-01-02T00:00:00Z');
INSERT INTO todos VALUES ('t-done', 2, 'p1', 'Done', '', 'done', 'feature', 'medium',
  '[]', '[]', NULL, '[]', 0.0, '2026-01-01T00:00:02Z', '2026-01-01T00:00:02Z');
INSERT INTO todos VALUES ('t-open-first', 4, 'p1', 'Open first', 'Body', 'open', 'feature', 'low',
  '[]', '[]', NULL, '[1,9]', 1.0, '2026-01-01T00:00:05Z', '2026-01-01T00:00:05Z');
INSERT INTO todos VALUES ('t-doing', 5, 'p1', 'Doing', '', 'in_progress', 'chore', 'medium',
  '[]', '[]', NULL, '[]', 0.5, '2026-01-01T00:00:03Z', '2026-01-01T00:00:03Z');
INSERT INTO todos VALUES ('t-open-tie', 6, 'p1', 'Open tie', '', 'open', 'feature', 'medium',
  '[]', '[]', NULL, '[]', 1.0, '2026-01-01T00:00:04Z', '2026-01-01T00:00:04Z');
INSERT INTO todos VALUES ('t-other-one', 1, 'p2', 'Other project one', '', 'open', 'feature', 'medium',
  '[]', '[]', NULL, '[]', 0.0, '2026-01-01T00:00:06Z', '2026-01-01T00:00:06Z');
INSERT INTO todos VALUES ('t-other-seven', 7, 'p2', 'Other project seven', '', 'open', 'feature', 'medium',
  '[]', '[]', NULL, '[]', 0.0, '2026-01-01T00:00:07Z', '2026-01-01T00:00:07Z');
";

const ATTACHMENT_META: &str = r#"{"id":"att1","filename":"notes.txt","mimeType":"text/plain","sizeBytes":5,"createdAt":"2026-01-01T00:00:08Z"}"#;

struct Fixture {
    _dir: tempfile::TempDir,
    ctx: Arc<PluginContext>,
    host: Arc<FakeHostDb>,
    events: Arc<std::sync::Mutex<Vec<mainframe_types::events::DaemonEvent>>>,
}

async fn released_database() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let db = rusqlite::Connection::open(dir.path().join("data.db")).unwrap();
    db.execute_batch(RELEASED_TODOS_DDL).unwrap();
    apply_github_schema(&db).unwrap();
    db.execute_batch(ROWS).unwrap();
    db.pragma_update(None, "user_version", 1).unwrap();
    drop(db);
    let attachments = dir.path().join("attachments").join("t-open-first");
    std::fs::create_dir_all(&attachments).unwrap();
    std::fs::write(attachments.join("att1.json"), ATTACHMENT_META).unwrap();
    std::fs::write(attachments.join("att1-notes.txt"), "hello").unwrap();

    let host = Arc::new(FakeHostDb::default());
    let capabilities = vec![
        PluginCapability::Storage,
        PluginCapability::ChatCreate,
        PluginCapability::UiNotifications,
    ];
    let (ctx, events) = build_context(dir.path(), capabilities, Arc::clone(&host));
    migrations::run(&ctx).await.unwrap();
    Fixture {
        _dir: dir,
        ctx,
        host,
        events,
    }
}

fn state(f: &Fixture) -> State<Arc<PluginContext>> {
    State(Arc::clone(&f.ctx))
}

async fn list(f: &Fixture, project_id: &str) -> Value {
    let query = Query(HashMap::from([(
        "projectId".to_string(),
        project_id.to_string(),
    )]));
    let (status, body) = read(get_todos(state(f), query).await).await;
    assert_eq!(status, StatusCode::OK);
    body
}

fn numbers(body: &Value) -> Vec<i64> {
    body["todos"]
        .as_array()
        .unwrap()
        .iter()
        .map(|todo| todo["number"].as_i64().unwrap())
        .collect()
}

#[tokio::test]
async fn lists_rows_in_the_released_order_and_shape() {
    let f = released_database().await;
    let body = list(&f, "p1").await;
    // status (text order), then order_index, then created_at.
    assert_eq!(numbers(&body), [2, 5, 6, 4, 1]);
    assert_eq!(
        body["todos"][4],
        json!({
            "id": "t-open-later", "number": 1, "project_id": "p1", "title": "Open later",
            "body": "", "status": "open", "type": "bug", "priority": "high",
            "labels": ["ui"], "assignees": ["sam"], "milestone": "v2", "dependencies": [],
            "order_index": 2.0, "created_at": "2026-01-01T00:00:01Z",
            "updated_at": "2026-01-02T00:00:00Z",
        })
    );
    assert_eq!(numbers(&list(&f, "p2").await), [1, 7]);
}

#[tokio::test]
async fn new_todos_number_past_each_projects_highest() {
    let f = released_database().await;
    for (project, expected) in [("p1", 7), ("p2", 8), ("p1", 8)] {
        let (status, body) = read(
            post_todo(
                state(&f),
                Json(json!({ "projectId": project, "title": "New" })),
            )
            .await,
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        assert_eq!(body["todo"]["number"], json!(expected), "{project}");
    }
}

#[tokio::test]
async fn dependencies_resolve_inside_the_todos_project() {
    let f = released_database().await;
    let resp = start_session(
        state(&f),
        Path("t-open-first".to_string()),
        Json(json!({ "projectId": "p1" })),
    )
    .await;
    let (status, body) = read(resp).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body["initialMessage"],
        json!(
            "**#4 Open first**\nType: Feature | Priority: Low | Labels: none\nDependencies: #1 Open later (open)\n\n## Description\nBody"
        )
    );
    assert_eq!(f.host.created.lock().unwrap().len(), 1);

    let resp = move_todo(
        state(&f),
        Path("t-open-first".to_string()),
        Json(json!({ "status": "done" })),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::OK);
    let warnings = f
        .events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|event| match event {
            mainframe_types::events::DaemonEvent::PluginNotification { title, body, .. } => {
                Some((title.clone(), body.clone()))
            }
            _ => None,
        })
        .collect::<Vec<_>>();
    assert_eq!(
        warnings,
        [(
            "#4 Open first has open dependencies".to_string(),
            "#1 Open later".to_string()
        )]
    );
}

#[tokio::test]
async fn existing_attachments_list_and_read() {
    let f = released_database().await;
    let id = || Path("t-open-first".to_string());
    let (status, body) = read(list_attachments(state(&f), id()).await).await;
    assert_eq!(status, StatusCode::OK);
    let meta: Value = serde_json::from_str(ATTACHMENT_META).unwrap();
    assert_eq!(body, json!({ "attachments": [meta.clone()] }));

    let path = Path(("t-open-first".to_string(), "att1".to_string()));
    let (status, body) = read(get_attachment(state(&f), path).await).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "data": "aGVsbG8=", "meta": meta }));
}
