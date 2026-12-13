use super::*;

#[tokio::test]
async fn failed_worktree_creation_discards_the_fork() {
    use crate::chat_manager::ChatStore as _;

    let project = project();
    let source = test_chat("source");
    let deps = FakeDeps::with_chats(vec![source.clone()]);
    deps.set_project_path(project.path().to_str().unwrap());
    let manager = ChatManager::new(deps.clone());

    let result = manager
        .fork_to_worktree(&source.id, "missing-base", "feature")
        .await;

    assert!(matches!(
        result,
        Err(crate::chat_manager::ForkError::Config(_))
    ));
    assert_eq!(
        deps.chats_list("p1")
            .unwrap()
            .into_iter()
            .map(|chat| chat.id)
            .collect::<Vec<_>>(),
        [source.id]
    );
}
