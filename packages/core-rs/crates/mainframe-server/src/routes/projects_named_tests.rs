use super::*;

use crate::test_support::body_json;

fn dir_string(dir: &tempfile::TempDir) -> String {
    dir.path().to_string_lossy().into_owned()
}

async fn put(ctx: &Arc<AppCtx>, id: &str, folders: &[&String]) -> (StatusCode, serde_json::Value) {
    let body = Bytes::from(json!({ "folders": folders }).to_string());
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
    let body = Bytes::from(json!({ "name": "Northwind", "folders": [first] }).to_string());
    let (_, created) = body_json(create_named(State(ctx.clone()), body).await)
        .await
        .unwrap();
    let id = created["data"]["id"].as_str().unwrap().to_string();
    let chat = ctx
        .chat
        .chat_manager
        .create_chat_with_defaults(
            mainframe_types::chat::NewChat {
                project_id: id.clone(),
                adapter_id: "claude".to_string(),
                ..Default::default()
            },
            None,
            None,
        )
        .await
        .unwrap();
    ctx.chat.chat_manager.start_chat(&chat.id).await;
    assert!(ctx.chat.chat_manager.is_chat_running(&chat.id));

    let (status, body) = put(&ctx, &id, &[&second, &first]).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["data"]["runningChatIds"], json!([chat.id]));
    let (status, body) = put(&ctx, &id, &[&first, &second]).await;
    assert_eq!(status, StatusCode::OK, "same working folder: {body}");

    ctx.chat.chat_manager.end_chat(&chat.id).await;
    assert!(!ctx.chat.chat_manager.is_chat_running(&chat.id));
    let (status, body) = put(&ctx, &id, &[&second]).await;
    assert_eq!(
        (status, body["data"].clone()),
        (StatusCode::OK, json!([second]))
    );
}
