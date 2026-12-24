use super::*;
use mainframe_types::{chat::NewChat, chat_patch::ChatPatch};

#[tokio::test]
async fn separate_projects_and_daemons_cannot_find_or_edit_a_draft() {
    let server = spawn_test_server(None).await;
    let (dir, url) = project(&server).await;
    let (_other, other_url) = project(&server).await;
    let second = spawn_test_server(None).await;
    let same_path = second.create_project(dir.path().to_str().unwrap()).await;
    let remote_url = second.http_url(&format!("/api/projects/{same_path}/artifact-drafts"));
    fs::write(dir.path().join("note"), "private").unwrap();
    let client = Client::new();
    let capture = json!({"title":"Note","entrypoint":"note"});
    let created = data(client.post(&url).json(&capture)).await;
    let id = created["id"].as_str().unwrap();
    for other in [other_url, remote_url] {
        assert_eq!(data(client.get(&other)).await, json!([]));
        let item = format!("{other}/{id}");
        for request in [
            client.get(&item),
            client.get(format!("{item}/previous")),
            client.patch(&item).json(&edit("note", "")),
            client.patch(&item).json(&json!({"title":"Taken"})),
            client.delete(&item),
            client
                .post(format!("{item}/undo"))
                .json(&json!({"expectedRevision":1})),
            client
                .post(format!("{item}/keep"))
                .json(&json!({"expectedRevision":1})),
        ] {
            assert_eq!(
                request.send().await.unwrap().status(),
                StatusCode::NOT_FOUND
            );
        }
    }
    assert_eq!(data(client.get(format!("{url}/{id}"))).await, created);
}

#[tokio::test]
async fn remote_access_requires_a_paired_device_and_disallows_caching() {
    let secret = nanoid::nanoid!(40);
    let server = spawn_test_server(Some(secret.clone())).await;
    let (_dir, url) = project(&server).await;
    let disabled = spawn_test_server(None).await;
    let (_other, local_url) = project(&disabled).await;
    let remote = |url: &str| {
        Client::new()
            .get(url)
            .header("X-Forwarded-For", "203.0.113.1")
    };
    let previous = format!("{url}/draft/previous");
    for destination in [&url, &local_url, &previous] {
        let response = remote(destination).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
    for path in ["import", "draft/published", "draft/undo", "draft/keep"] {
        let response = Client::new()
            .post(format!("{url}/{path}"))
            .header("X-Forwarded-For", "203.0.113.1")
            .json(&json!({}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
    }
    let token = server.register_device_token(&secret, "paired").await;
    let response = remote(&url).bearer_auth(token).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["cache-control"], "no-store");
}

#[tokio::test]
async fn capture_uses_only_the_named_projects_chat_worktree() {
    let server = spawn_test_server(None).await;
    let root = tempfile::tempdir().unwrap();
    let id = server.create_project(root.path().to_str().unwrap()).await;
    let url = server.http_url(&format!("/api/projects/{id}/artifact-drafts"));
    let (_other, other) = project(&server).await;
    fs::write(root.path().join("note"), "root").unwrap();
    let tree = tempfile::tempdir().unwrap();
    fs::create_dir(tree.path().join(".git")).unwrap();
    fs::write(tree.path().join("note"), "a").unwrap();
    let worktree = tree.path().to_str().unwrap().to_string();
    let chat_id = server
        .ctx
        .core
        .db
        .call(move |db| {
            let chat = db.chats.create(&NewChat {
                project_id: id,
                adapter_id: "mock".into(),
                ..Default::default()
            })?;
            db.chats.update(
                &chat.id,
                &ChatPatch {
                    worktree_path: Some(Some(worktree)),
                    ..Default::default()
                },
            )?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    let body = json!({"title":"Note","entrypoint":"note","chatId":chat_id});
    let capture = |url: &str| Client::new().post(url).json(&body);
    assert_eq!(
        capture(&other).send().await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        data(capture(&url)).await["files"][0]["contentBase64"],
        "YQ=="
    );
    drop(tree);
    assert_eq!(
        capture(&url).send().await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
}
