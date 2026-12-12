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
