use super::*;

#[tokio::test]
async fn recreate_worktree_failure_returns_error_without_update() {
    let harness = Harness::default();
    seed(&harness, |chat| {
        chat.worktree_path = Some("/project/rec/.worktrees/feature".into());
        chat.branch_name = Some("feature".into());
    });
    *harness.deps.workspace.add_worktree_failure.lock_recover() = Some("git refused".into());

    let result = recreate_chat_worktree(&harness.shared, "chat-1").await;

    assert!(
        matches!(result, Err(DegradedRecoveryError::WorktreeRecreateFailed(error)) if error.to_string() == "git refused")
    );
    assert!(harness.deps.events().is_empty());
}
