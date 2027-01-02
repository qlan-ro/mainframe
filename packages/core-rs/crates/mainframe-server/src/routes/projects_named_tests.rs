use super::*;

use crate::routes::git_scope::resolve_work_scope;
use crate::test_support::body_json;

fn dir_string(dir: &tempfile::TempDir) -> String {
    dir.path().to_string_lossy().into_owned()
}

async fn put(ctx: &Arc<AppCtx>, id: &str, folders: &[&String]) -> (StatusCode, serde_json::Value) {
    let pid = id.to_owned();
    let expected = ctx
        .core
        .db
        .call(move |db| db.projects.folders(&pid))
        .await
        .unwrap();
    let body = Bytes::from(json!({ "folders": folders, "expectedFolders": expected }).to_string());
    body_json(put_folders(State(ctx.clone()), Path(id.to_string()), body).await)
        .await
        .unwrap()
}

#[tokio::test]
async fn a_running_chat_keeps_its_directory_until_it_stops() {
    let ctx = AppCtx::test_ctx();
    ctx.core
        .adapter_registry
        .register(crate::chat_test_support::StubAdapter::live("claude"));
    let (first, second) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (first, second) = (dir_string(&first), dir_string(&second));
    let id = project(&ctx, &first).await;
    let chat = draft(&ctx, &id).await;
    ctx.chat.chat_manager.start_chat(&chat).await;
    assert!(ctx.chat.chat_manager.is_chat_running(&chat));

    let (status, body) = put(&ctx, &id, &[&second, &first]).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["data"]["runningChatIds"], json!([chat]));
    let (status, body) = put(&ctx, &id, &[&first, &second]).await;
    assert_eq!(status, StatusCode::OK, "same working folder: {body}");

    ctx.chat.chat_manager.end_chat(&chat).await;
    assert!(!ctx.chat.chat_manager.is_chat_running(&chat));
    let (status, body) = put(&ctx, &id, &[&second]).await;
    assert_eq!(
        (status, body["data"].clone()),
        (StatusCode::OK, json!([second]))
    );
}

fn open(data: &tempfile::TempDir) -> Arc<AppCtx> {
    let path = data.path().join("test.db");
    let db = crate::Db::spawn(move || mainframe_db::DatabaseManager::open(&path)).unwrap();
    let ctx = Arc::new(
        AppCtx::test_builder(db, data.path().join("data"))
            .build()
            .unwrap(),
    );
    ctx.core
        .adapter_registry
        .register(crate::chat_test_support::StubAdapter::live("claude"));
    ctx
}

async fn project(ctx: &Arc<AppCtx>, first: &str) -> String {
    let body = Bytes::from(json!({ "name": "Northwind", "folders": [first] }).to_string());
    let (_, created) = body_json(create_named(State(ctx.clone()), body).await)
        .await
        .unwrap();
    created["data"]["id"].as_str().unwrap().to_string()
}

async fn draft(ctx: &AppCtx, id: &str) -> String {
    ctx.chat
        .chat_manager
        .create_chat_with_defaults(
            mainframe_types::chat::NewChat {
                project_id: id.to_string(),
                adapter_id: "claude".to_string(),
                ..Default::default()
            },
            None,
            None,
        )
        .await
        .unwrap()
        .id
}

async fn send_in(ctx: &AppCtx, chat: &str, expected: &str) {
    let manager = &ctx.chat.chat_manager;
    manager
        .send_message(chat, "read brief.md", None, None)
        .await
        .unwrap();
    assert_eq!(
        manager.get_session_for_chat(chat).unwrap().project_path(),
        expected
    );
    manager.end_chat(chat).await;
}

#[tokio::test]
async fn sent_chat_keeps_its_folder_across_restart_but_a_draft_follows_the_project() {
    let data = tempfile::tempdir().unwrap();
    let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (first, second) = (dir_string(&a), dir_string(&b));
    let ctx = open(&data);
    let id = project(&ctx, &first).await;
    std::fs::write(a.path().join("brief.md"), "original").unwrap();
    std::fs::write(b.path().join("brief.md"), "replacement").unwrap();
    let sent = draft(&ctx, &id).await;
    let empty = draft(&ctx, &id).await;
    send_in(&ctx, &sent, &first).await;
    assert_eq!(put(&ctx, &id, &[&second]).await.0, StatusCode::OK);
    drop(ctx);

    let ctx = open(&data);
    ctx.chat.chat_manager.resume_chat(&sent).await;
    let base = resolve_work_scope(&ctx, &id, Some(&sent), None)
        .await
        .map(|scope| scope.path)
        .unwrap();
    let brief = std::fs::read_to_string(std::path::Path::new(&base).join("brief.md")).unwrap();
    assert_eq!(brief, "original");
    let record = ctx.require_chat(&sent).await.unwrap();
    assert_eq!(json!(record)["boundProjectPath"], first);
    send_in(&ctx, &sent, &first).await;
    send_in(&ctx, &empty, &second).await;
}

#[tokio::test]
async fn missing_bound_folder_rejects_files_and_turns_even_with_another_folder_available() {
    let data = tempfile::tempdir().unwrap();
    let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let first = dir_string(&a);
    let ctx = open(&data);
    let id = project(&ctx, &first).await;
    let chat = draft(&ctx, &id).await;
    send_in(&ctx, &chat, &first).await;
    assert_eq!(put(&ctx, &id, &[&dir_string(&b)]).await.0, StatusCode::OK);
    a.close().unwrap();

    let manager = &ctx.chat.chat_manager;
    let stored = manager.get_chat(&chat).unwrap();
    assert_eq!(stored.missing_directory_path.as_ref(), Some(&first));
    let err = resolve_work_scope(&ctx, &id, Some(&chat), None)
        .await
        .map(|scope| scope.path)
        .unwrap_err();
    let (status, body) = body_json(err.into_response()).await.unwrap();
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(body["error"].as_str().unwrap().contains(&first), "{body}");
    let err = manager
        .send_message(&chat, "read brief.md", None, None)
        .await
        .unwrap_err();
    assert!(err.to_string().contains(&first), "{err}");
    assert!(!manager.is_chat_running(&chat));
}

#[tokio::test]
async fn racing_first_send_and_folder_edit_agree_on_the_chat_directory() {
    let ctx = AppCtx::test_ctx();
    ctx.core
        .adapter_registry
        .register(crate::chat_test_support::StubAdapter::live("claude"));
    let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (first, second) = (dir_string(&a), dir_string(&b));
    let id = project(&ctx, &first).await;
    let chat = draft(&ctx, &id).await;
    let manager = &ctx.chat.chat_manager;
    let folders = [&second];
    let (sent, (status, _)) = tokio::join!(
        manager.send_message(&chat, "read brief.md", None, None),
        put(&ctx, &id, &folders)
    );
    sent.unwrap();
    let expected = match status {
        StatusCode::OK => second,
        StatusCode::CONFLICT => first,
        other => panic!("unexpected status {other}"),
    };
    assert_eq!(
        manager.get_session_for_chat(&chat).unwrap().project_path(),
        expected
    );
    assert_eq!(
        resolve_work_scope(&ctx, &id, Some(&chat), None)
            .await
            .map(|scope| scope.path)
            .unwrap(),
        expected
    );
    manager.end_chat(&chat).await;
}

#[tokio::test]
async fn unlinking_the_last_folder_does_not_replace_a_lost_managed_directory() {
    let data = tempfile::tempdir().unwrap();
    let ctx = open(&data);
    let linked = tempfile::tempdir().unwrap();
    let id = project(&ctx, &dir_string(&linked)).await;
    assert_eq!(put(&ctx, &id, &[]).await.0, StatusCode::OK);
    let managed = ctx.require_project(&id).await.unwrap().path;
    let chat = draft(&ctx, &id).await;
    send_in(&ctx, &chat, &managed).await;
    assert_eq!(
        put(&ctx, &id, &[&dir_string(&linked)]).await.0,
        StatusCode::OK
    );
    std::fs::remove_dir(&managed).unwrap();
    assert_eq!(put(&ctx, &id, &[]).await.0, StatusCode::OK);
    assert_eq!(
        ctx.chat
            .chat_manager
            .get_chat(&chat)
            .unwrap()
            .missing_directory_path,
        Some(managed)
    );
}

#[tokio::test]
async fn an_explicit_worktree_keeps_its_own_route_during_a_folder_edit() {
    let data = tempfile::tempdir().unwrap();
    let ctx = open(&data);
    let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let id = project(&ctx, &dir_string(&a)).await;
    let wt = tempfile::tempdir().unwrap();
    std::fs::write(wt.path().join(".git"), "gitdir: unused").unwrap();
    let path = dir_string(&wt);
    let manager = &ctx.chat.chat_manager;
    let chat = manager
        .create_chat_with_defaults(
            mainframe_types::chat::NewChat {
                project_id: id.clone(),
                adapter_id: "claude".to_string(),
                ..Default::default()
            },
            Some(&path),
            Some("topic"),
        )
        .await
        .unwrap();
    manager.start_chat(&chat.id).await;
    assert_eq!(put(&ctx, &id, &[&dir_string(&b)]).await.0, StatusCode::OK);
    assert_eq!(
        ctx.resolve_scope(&id, Some(&chat.id)).await.unwrap().path,
        path
    );
    send_in(&ctx, &chat.id, &path).await;
}

#[tokio::test]
async fn renaming_changes_the_display_name_and_keeps_the_folder() {
    let ctx = AppCtx::test_ctx();
    let dir = tempfile::tempdir().unwrap();
    let path = dir_string(&dir);
    let id = project(&ctx, &path).await;
    let body = Bytes::from(json!({"name":"  Workshop  "}).to_string());
    assert_eq!(
        rename(State(ctx.clone()), Path(id.clone()), body)
            .await
            .status(),
        StatusCode::OK
    );
    let saved = ctx.require_project(&id).await.unwrap();
    assert_eq!(saved.name, "Workshop");
    assert_eq!(saved.path, path);
}

#[tokio::test]
async fn retry_after_restart_finds_the_saved_project() {
    let data = tempfile::tempdir().unwrap();
    let create = |name| Bytes::from(json!({"name":name, "requestId":"create-1"}).to_string());
    let first = create_named(State(open(&data)), create("Atlas")).await;
    let (status, body) = body_json(first).await.unwrap();
    assert_eq!(status, StatusCode::OK);
    let ctx = open(&data);
    let retried = create_named(State(ctx.clone()), create("Atlas")).await;
    let (status, saved) = body_json(retried).await.unwrap();
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"], saved["data"]);
    let other = create_named(State(ctx), create("Another")).await;
    assert_eq!(other.status(), StatusCode::CONFLICT);
}
