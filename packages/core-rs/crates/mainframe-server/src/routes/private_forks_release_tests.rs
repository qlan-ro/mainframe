use super::*;
use crate::routes::route_test_support::{create_chat, new_chat};

async fn release(client: &RouteClient, project: &str) -> Value {
    let route = format!("POST /api/projects/{project}/private-forks/release");
    client.data(&route, "").await["releasedChatIds"].take()
}

async fn chat(client: &RouteClient, id: &str) -> Value {
    client.data(&format!("GET /api/chats/{id}"), "").await
}

#[tokio::test]
async fn a_lost_projects_forks_stay_usable_in_their_folder_without_a_project() {
    let data = tempfile::tempdir().unwrap();
    let (client, live, project) = start(open(&data)).await;
    let folder = client.ctx.require_project(&project).await.unwrap().path;
    let used = fork(&client, &project, "req-1").await["id"].clone();
    let fresh = fork(&client, &project, "req-2").await["id"].clone();
    let own = create_chat(&client.ctx, new_chat(&project)).await.id;
    let used = used.as_str().unwrap();
    let manager = &client.ctx.chat.chat_manager;
    manager
        .send_message(used, "Continue", None, None)
        .await
        .unwrap();

    let mut released = release(&client, &project).await;
    let released = released.as_array_mut().unwrap();
    released.sort_by_key(ToString::to_string);
    let mut expected = vec![json!(used), fresh.clone()];
    expected.sort_by_key(ToString::to_string);
    assert_eq!(*released, expected);
    assert_eq!(release(&client, &project).await, json!([]), "repeats");
    assert_eq!(chat(&client, &own).await["projectId"], json!(project));
    for id in [used, fresh.as_str().unwrap()] {
        let moved = chat(&client, id).await;
        assert_eq!(moved["noProject"], true, "{moved}");
        assert_eq!(moved["boundProjectPath"], json!(folder));
        assert!(moved["scratchPath"].is_null());
        assert!(history(&client, id).await.contains("Plan ready."));
    }

    live.end_turn(used, "success");
    client
        .data(&format!("DELETE /api/projects/{project}"), "")
        .await;
    drop(client);
    let (client, live) = serve(open(&data)).await;
    let manager = &client.ctx.chat.chat_manager;
    let fresh = fresh.as_str().unwrap();
    manager
        .send_message(fresh, "Go on", None, None)
        .await
        .unwrap();
    let [(to, sent)] = live.sent().try_into().unwrap();
    assert_eq!(to, fresh);
    assert!(sent.contains("Plan ready.") && sent.ends_with("Go on"));
}

#[tokio::test]
async fn only_a_personal_worker_releases_forks_and_only_of_a_known_project() {
    let (client, _live, _) = start(AppCtx::test_ctx()).await;
    let missing = "POST /api/projects/missing/private-forks/release";
    assert_eq!(client.send(missing, "").await.0, StatusCode::NOT_FOUND);

    let db =
        crate::Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")));
    let data = tempfile::tempdir().unwrap();
    let ctx = AppCtx::test_builder(db.unwrap(), data.path().join("data"));
    let ctx = ctx.personal_worker(false).build().unwrap();
    let (client, _live, project) = start(Arc::new(ctx)).await;
    let id = fork(&client, &project, "req-1").await["id"].clone();
    let route = format!("POST /api/projects/{project}/private-forks/release");
    assert_eq!(client.send(&route, "").await.0, StatusCode::FORBIDDEN);
    let kept = chat(&client, id.as_str().unwrap()).await;
    assert_eq!(kept["projectId"], json!(project));
}
