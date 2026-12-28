//! The link between a task and its sessions, over the mounted app.

use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

const IMPORT: &str = "POST /api/task-sessions/import";

async fn task_of(client: &RouteClient, chat: &str) -> Value {
    let chat = client.data(&format!("GET /api/chats/{chat}"), "").await;
    chat["taskKey"].clone()
}

#[tokio::test]
async fn several_sessions_keep_the_task_they_were_made_for_and_a_deleted_one_leaves_it() {
    let (client, project, _) = RouteClient::with_chat().await;
    let body = json!({ "projectId": project.id, "adapterId": "claude", "taskKey": "issue:p1:i1" });
    let mut made = Vec::new();
    for _ in 0..2 {
        let chat = client.data("POST /api/chats", &body).await;
        assert_eq!(chat["taskKey"], "issue:p1:i1");
        made.push(chat["id"].as_str().unwrap().to_owned());
    }
    let gone = made[0].clone();
    let deleted = client.ctx.core.db.call(move |db| db.chats.delete(&gone));
    deleted.await.unwrap();

    let listed = client.data("GET /api/chats", "").await;
    let of_task: Vec<&str> = listed
        .as_array()
        .unwrap()
        .iter()
        .filter(|chat| chat["taskKey"] == "issue:p1:i1")
        .map(|chat| chat["id"].as_str().unwrap())
        .collect();
    assert_eq!(of_task, [made[1].as_str()]);

    let mut unknown = body;
    unknown["taskKey"] = json!("issue:p1");
    let (status, _) = client.send("POST /api/chats", unknown).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn an_imported_list_links_only_chats_that_exist_and_have_no_task() {
    let (client, project, open) = RouteClient::with_chat().await;
    let started = create_chat(
        &client.ctx,
        mainframe_types::chat::NewChat {
            task_key: Some("todo:own".into()),
            ..new_chat(&project.id)
        },
    )
    .await;
    let list = json!({ "links": [
        { "taskKey": "todo:t1", "chatId": open.id },
        { "taskKey": "today:t2", "chatId": open.id },
        { "taskKey": "todo:t1", "chatId": started.id },
        { "taskKey": "todo:t1", "chatId": "gone" },
    ] });
    assert_eq!(client.data(IMPORT, &list).await, json!({ "imported": 1 }));
    assert_eq!(client.data(IMPORT, &list).await, json!({ "imported": 0 }));
    assert_eq!(task_of(&client, &open.id).await, "todo:t1");
    assert_eq!(task_of(&client, &started.id).await, "todo:own");

    let bad = json!({ "links": [{ "taskKey": "t1", "chatId": open.id }] });
    assert_eq!(client.send(IMPORT, bad).await.0, StatusCode::BAD_REQUEST);
}

/// A daemon on the store at `dir`, as after a restart.
async fn daemon_at(dir: &std::path::Path) -> RouteClient {
    let file = dir.join("mainframe.db");
    let store = crate::Db::spawn(move || mainframe_db::DatabaseManager::open(&file)).unwrap();
    let ctx = AppCtx::test_builder(store, dir.join("data"))
        .build()
        .unwrap();
    ctx.core
        .adapter_registry
        .register(StubAdapter::new("claude", false));
    RouteClient::start(std::sync::Arc::new(ctx)).await
}

#[tokio::test]
async fn a_repeated_request_for_a_session_finds_the_one_it_made() {
    let dir = tempfile::tempdir().unwrap();
    let client = daemon_at(dir.path()).await;
    let project = create_project(&client.ctx, "default").await;
    let body = json!({
        "projectId": project.id, "adapterId": "claude", "taskKey": "todo:t1", "requestId": "start-1",
    });
    let create = async |client: &RouteClient| {
        let chat = client.data("POST /api/chats", &body).await;
        assert_eq!(chat["taskKey"], "todo:t1");
        chat["id"].as_str().unwrap().to_owned()
    };
    let (first, second) = tokio::join!(create(&client), create(&client));
    assert_eq!(first, second, "two requests at once");
    drop(client);

    let client = daemon_at(dir.path()).await;
    assert_eq!(create(&client).await, first, "after a restart");
    let listed = client.data("GET /api/chats", "").await;
    assert_eq!(listed.as_array().unwrap().len(), 1);

    let archive = format!("POST /api/chats/{first}/archive");
    assert!(client.send(&archive, "{}").await.0.is_success());
    assert_ne!(create(&client).await, first, "an archived session is over");
}

#[tokio::test]
async fn a_session_is_never_stored_without_its_worktree() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let project = create_project(&client.ctx, "worktree").await;
    let crash = "CREATE TRIGGER crash BEFORE UPDATE OF worktree_path ON chats
        BEGIN SELECT RAISE(ABORT, 'crash'); END";
    let db = &client.ctx.core.db;
    db.call(move |db| Ok(db.connection().execute_batch(crash)?))
        .await
        .unwrap();
    let body = json!({
        "projectId": project.id, "adapterId": "claude", "requestId": "start-1",
        "worktreePath": "/work/trees/fix", "branchName": "fix",
    });
    client.send("POST /api/chats", body.clone()).await;
    let chat = client.data("POST /api/chats", &body).await;
    let place = json!([chat["worktreePath"], chat["branchName"]]);
    assert_eq!(place, json!(["/work/trees/fix", "fix"]));
}
