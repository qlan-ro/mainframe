use super::*;

#[tokio::test]
async fn stale_project_id_cannot_fall_back_to_another_project() {
    let ctx = crate::AppCtx::test_ctx();
    let project = ctx
        .core
        .db
        .call(|db| db.projects.create("/other", None))
        .await
        .unwrap();
    let registry = DbProjectRegistry::new(ctx.core.db.clone());
    assert_eq!(
        registry.resolve_project_root(None).await.unwrap(),
        project.path
    );
    assert!(
        registry
            .resolve_project_root(Some("missing"))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn a_chat_worktree_is_the_folder_stored_on_the_chat() {
    let ctx = crate::AppCtx::test_ctx();
    let (plain, in_worktree) = ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/project", None)?;
            let new_chat = mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".to_string(),
                ..Default::default()
            };
            let plain = db.chats.create(&new_chat)?;
            let in_worktree = db.chats.create(&new_chat)?;
            let patch = mainframe_types::chat_patch::ChatPatch {
                worktree_path: Some(Some("/project/.worktrees/fix".to_string())),
                ..Default::default()
            };
            db.chats.update(&in_worktree.id, &patch)?;
            Ok((plain.id, in_worktree.id))
        })
        .await
        .unwrap();
    let registry = DbProjectRegistry::new(ctx.core.db.clone());
    assert_eq!(registry.chat_worktree(&plain).await.unwrap(), None);
    assert_eq!(
        registry.chat_worktree(&in_worktree).await.unwrap(),
        Some("/project/.worktrees/fix".to_string())
    );
}

#[tokio::test]
async fn dropping_event_source_releases_the_daemon_receiver() {
    let (tx, _) = broadcast::channel(16);
    let source = DaemonEventSource::spawn(tx.subscribe());
    assert_eq!(tx.receiver_count(), 1);
    drop(source);
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(2),
        std::time::Duration::from_millis(5),
        async || tx.receiver_count() == 0,
    )
    .await
    .unwrap();
}
