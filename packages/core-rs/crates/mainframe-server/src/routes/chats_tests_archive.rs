async fn chat_in_new_worktree(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    branch: &str,
) -> mainframe_types::chat::Chat {
    let chats = &ctx.chat.chat_manager;
    let chat = chats
        .create_chat(NewChat {
            project_id: project_id.to_owned(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    chats
        .enable_worktree(&chat.id, "release", branch)
        .await
        .unwrap();
    crate::worktree_base_tests::stored_chat(ctx, &chat.id).await
}

/// The archive answer's `worktree` and whether the worktree is still on disk.
async fn archived_worktree(
    client: &RouteClient,
    chat: &mainframe_types::chat::Chat,
    query: &str,
) -> (Value, bool) {
    let route = format!("POST /api/chats/{}/archive{query}", chat.id);
    let data = client.data(&route, "").await;
    let stored = crate::worktree_base_tests::stored_chat(&client.ctx, &chat.id).await;
    assert_eq!(stored.status, ChatStatus::Archived);
    let on_disk = std::path::Path::new(chat.worktree_path.as_deref().unwrap()).exists();
    (data["worktree"].clone(), on_disk)
}

#[tokio::test]
async fn archive_removes_a_worktree_only_when_asked_and_nothing_would_be_lost() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "archive_removes_a_worktree_only_when_asked_and_nothing_would_be_lost",
    ) {
        return;
    }
    let (ctx, project_id, _repo) = crate::worktree_base_tests::project().await;
    let client = RouteClient::start(ctx.clone()).await;

    for (branch, query) in [("unasked", ""), ("other-value", "?deleteWorktree=1")] {
        let chat = chat_in_new_worktree(&ctx, &project_id, branch).await;
        assert_eq!(
            archived_worktree(&client, &chat, query).await,
            (Value::Null, true),
            "{query}"
        );
    }

    let dirty = chat_in_new_worktree(&ctx, &project_id, "dirty").await;
    let notes = std::path::Path::new(dirty.worktree_path.as_deref().unwrap()).join("notes.txt");
    std::fs::write(notes, "mine").unwrap();
    assert_eq!(
        archived_worktree(&client, &dirty, "?deleteWorktree=true").await,
        (json!("uncommitted_changes"), true)
    );

    let clean = chat_in_new_worktree(&ctx, &project_id, "clean").await;
    assert_eq!(
        archived_worktree(&client, &clean, "?deleteWorktree=true").await,
        (json!("removed"), false)
    );
}

/// Each request saw something the session is no longer; only the one that saw it as it is archives it.
#[tokio::test]
async fn an_idle_archive_takes_only_the_session_the_person_saw_and_keeps_its_worktree() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "an_idle_archive_takes_only_the_session_the_person_saw_and_keeps_its_worktree",
    ) {
        return;
    }
    let (ctx, project_id, _repo) = crate::worktree_base_tests::project().await;
    let client = RouteClient::start(ctx.clone()).await;
    let chat = chat_in_new_worktree(&ctx, &project_id, "kept").await;
    let route = format!("/api/chats/{}", chat.id);
    let side = client.data(&format!("POST {route}/side-chat"), "").await;
    let chat = client.data(&format!("GET {route}"), "").await;
    let seen = json!({
        "expectedUpdatedAt": chat["updatedAt"],
        "sideChat": { "id": side["id"], "updatedAt": chat["sideChatUpdatedAt"] },
        "keepWorktree": chat["worktreePath"],
    });
    let archive = format!("POST {route}/archive-idle");

    let earlier = "2020-01-01T00:00:00.000Z";
    for (field, value) in [
        ("expectedUpdatedAt", json!(earlier)),
        ("sideChat", Value::Null),
        (
            "sideChat",
            json!({ "id": side["id"], "updatedAt": earlier }),
        ),
        ("keepWorktree", Value::Null),
        ("keepWorktree", json!("/another/worktree")),
    ] {
        let mut stale = seen.clone();
        stale[field] = value;
        let (status, refused) = client.send(&archive, stale.clone()).await;
        assert_eq!(status, 409, "{stale}: {refused}");
    }
    assert_eq!(client.send(&archive, "").await.0, 400);
    let missing = client.send("POST /api/chats/gone/archive-idle", seen.clone());
    assert_eq!(missing.await.0, 409, "404 means a daemon without the route");
    assert_eq!(
        client.data(&format!("GET {route}"), "").await["status"],
        "active"
    );
    let side_route = format!("GET /api/chats/{}", side["id"].as_str().unwrap());
    client.data(&side_route, "").await;

    let (status, archived) = client.send(&archive, seen).await;
    assert_eq!(status, 200, "{archived}");
    assert_eq!(
        client.data(&format!("GET {route}"), "").await["status"],
        "archived"
    );
    assert_eq!(client.send(&side_route, "").await.0, 404);
    assert!(std::path::Path::new(chat["worktreePath"].as_str().unwrap()).exists());
}

/// A session that will not stop refuses the archive, a delete from the branch menu still finds it, and a retry archives.
#[tokio::test]
async fn archive_refuses_a_session_that_will_not_stop_and_the_worktree_stays_protected() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "archive_refuses_a_session_that_will_not_stop_and_the_worktree_stays_protected",
    ) {
        return;
    }
    let (ctx, project_id, _repo) = crate::worktree_base_tests::project().await;
    let adapter = StubAdapter::live("claude");
    ctx.core.adapter_registry.register(adapter.clone());
    let client = RouteClient::start(ctx.clone()).await;
    let chat = chat_in_new_worktree(&ctx, &project_id, "stuck").await;
    ctx.chat.chat_manager.start_chat(&chat.id).await;
    let live = adapter.live.as_ref().unwrap();
    live.refuse_kill
        .store(true, std::sync::atomic::Ordering::SeqCst);
    let archive = format!("POST /api/chats/{}/archive?deleteWorktree=true", chat.id);
    let worktree = chat.worktree_path.clone().unwrap();

    let (status, refused) = client.send(&archive, "").await;
    assert_eq!(status, 409, "{refused}");
    assert!(
        refused["error"]
            .as_str()
            .unwrap()
            .contains("did not stop, so nothing was archived"),
        "{refused}"
    );
    let stored = crate::worktree_base_tests::stored_chat(&ctx, &chat.id).await;
    assert_eq!(stored.status, ChatStatus::Active);
    assert!(ctx.chat.chat_manager.is_chat_running(&chat.id));

    let delete = format!("POST /api/projects/{project_id}/git/delete-worktree");
    let (status, asked) = client
        .send(&delete, json!({ "worktreePath": worktree }))
        .await;
    assert_eq!(status, 409, "{asked}");
    let acknowledged = json!({ "worktreePath": worktree, "acknowledged": asked["confirmToken"] });
    let (status, kept) = client.send(&delete, acknowledged).await;
    assert_eq!(status, 409, "{kept}");
    assert!(std::path::Path::new(&worktree).exists());

    live.refuse_kill
        .store(false, std::sync::atomic::Ordering::SeqCst);
    assert_eq!(
        archived_worktree(&client, &chat, "?deleteWorktree=true").await,
        (json!("removed"), false)
    );
}

/// The archive has stopped the agent and waits for the chat's queue when its client goes away.
#[tokio::test]
async fn an_archive_finishes_after_its_client_disconnects() {
    let ctx = AppCtx::test_ctx();
    let adapter = StubAdapter::live("claude");
    ctx.core.adapter_registry.register(adapter.clone());
    let project = create_project(&ctx, "archive-disconnect").await;
    let chat = create_chat(&ctx, new_chat(&project.id)).await;
    let chats = &ctx.chat.chat_manager;
    chats.start_chat(&chat.id).await;
    let queue = chats.hold_result_queue(&chat.id).await;

    let archive = format!("POST /api/chats/{}/archive", chat.id);
    let stopped = || adapter.kills.load(std::sync::atomic::Ordering::SeqCst) > 0;
    send_and_disconnect(&ctx, &archive, Value::Null, stopped).await;
    drop(queue);

    let archived = async || {
        let stored = crate::worktree_base_tests::stored_chat(&ctx, &chat.id).await;
        stored.status == ChatStatus::Archived
    };
    let (limit, pause) = (Duration::from_secs(10), Duration::from_millis(5));
    let archived = poll_until(limit, pause, archived).await;
    archived.expect("the archive stopped with its request");
}
