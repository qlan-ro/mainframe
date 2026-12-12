//! Losses `git status` does not report: a worktree inside the removed one, a
//! lock, and commits made only inside a submodule.
use super::delete::delete;
use super::shared_project::{git, new_chat, register_project};
use super::*;

use crate::worktree_base_tests::{project, stored_chat};
use mainframe_services::workspace::WorktreeRemoval;

async fn chat_with_worktree(ctx: &Arc<AppCtx>, project_id: &str, branch: &str) -> (String, String) {
    let id = new_chat(ctx, project_id).await;
    ctx.chat
        .chat_manager
        .enable_worktree(&id, "release", branch)
        .await
        .unwrap();
    let worktree = stored_chat(ctx, &id).await.worktree_path.unwrap();
    (id, worktree)
}

async fn refusal(ctx: &Arc<AppCtx>, project_id: &str, worktree: &str) -> String {
    refusal_with_token(ctx, project_id, worktree).await.0
}

async fn refusal_with_token(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    worktree: &str,
) -> (String, serde_json::Value) {
    let request = serde_json::json!({ "worktreePath": worktree });
    let (status, body) = delete(ctx, project_id, request).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    let message = body["error"].as_str().unwrap().to_owned();
    (message, body["confirmToken"].clone())
}

#[tokio::test]
async fn a_worktree_holding_another_worktree_is_kept_with_its_uncommitted_work() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_worktree_holding_another_worktree_is_kept_with_its_uncommitted_work",
    ) {
        return;
    }
    let (ctx, p1, _repo) = project().await;
    let (outer_chat, outer) = chat_with_worktree(&ctx, &p1, "outer").await;
    let p2 = register_project(&ctx, &outer).await;
    let (inner_chat, inner) = chat_with_worktree(&ctx, &p2, "inner").await;
    assert!(inner.starts_with(&outer), "inner {inner} not under {outer}");
    let wip = std::path::Path::new(&inner).join("wip.txt");
    std::fs::write(&wip, "uncommitted work in the inner worktree").unwrap();
    ctx.chat.chat_manager.archive_chat(&inner_chat, false).await;

    let removal = ctx.chat.chat_manager.archive_chat(&outer_chat, true).await;

    assert_eq!(removal, Some(WorktreeRemoval::Refused));
    assert!(wip.exists());
    let inner_real = std::fs::canonicalize(&inner).unwrap();
    let named = format!(
        "worktree {} is inside it and would be deleted with everything in it",
        inner_real.display()
    );
    let (message, token) = refusal_with_token(&ctx, &p1, &outer).await;
    assert!(message.contains(&named), "{message}");
    assert!(
        token.is_null(),
        "a nested worktree's work cannot be acknowledged"
    );
    assert!(!message.contains("repository "), "named twice: {message}");
    assert!(wip.exists());
}

#[tokio::test]
async fn the_conflict_message_says_a_locked_worktree_is_locked() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "the_conflict_message_says_a_locked_worktree_is_locked",
    ) {
        return;
    }
    let (ctx, p1, repo) = project().await;
    let (chat, worktree) = chat_with_worktree(&ctx, &p1, "locked").await;
    git(
        repo.path(),
        &["worktree", "lock", "--reason", "on a usb drive", &worktree],
    );

    let removal = ctx.chat.chat_manager.archive_chat(&chat, true).await;

    assert_eq!(removal, Some(WorktreeRemoval::Refused));
    assert_eq!(
        refusal(&ctx, &p1, &worktree).await,
        "Deleting this worktree would lose work: it is locked."
    );
    assert!(std::path::Path::new(&worktree).exists());
}

#[tokio::test]
async fn the_conflict_message_says_submodule_commits_are_not_checked() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "the_conflict_message_says_submodule_commits_are_not_checked",
    ) {
        return;
    }
    let (ctx, p1, repo) = project().await;
    let lib = tempfile::tempdir().unwrap();
    git(lib.path(), &["init", "-q", "-b", "main"]);
    git(lib.path(), &["commit", "-q", "--allow-empty", "-m", "lib"]);
    let lib_url = lib.path().to_str().unwrap();
    git(repo.path(), &["submodule", "add", "-q", lib_url, "lib"]);
    git(repo.path(), &["commit", "-q", "-m", "add lib"]);
    let (chat, worktree) = chat_with_worktree(&ctx, &p1, "with-sub").await;
    let sub = std::path::Path::new(&worktree).join("lib");
    git(
        sub.parent().unwrap(),
        &["submodule", "update", "-q", "--init"],
    );
    git(&sub, &["switch", "-q", "-c", "side"]);
    git(&sub, &["commit", "-q", "--allow-empty", "-m", "only here"]);
    git(&sub, &["switch", "-q", "--detach", "main"]);

    let removal = ctx.chat.chat_manager.archive_chat(&chat, true).await;

    assert_eq!(removal, Some(WorktreeRemoval::Refused));
    let (message, token) = refusal_with_token(&ctx, &p1, &worktree).await;
    assert_eq!(
        message,
        "Deleting this worktree would lose work: it contains submodule directories, and work inside them is not checked. Mainframe cannot check all of it, so it will not delete this worktree."
    );
    assert!(token.is_null(), "submodule work cannot be acknowledged");
    assert!(sub.exists());
}

#[tokio::test]
async fn a_clean_worktree_is_removed_beside_chats_in_parent_missing_and_odd_project_paths() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_clean_worktree_is_removed_beside_chats_in_parent_missing_and_odd_project_paths",
    ) {
        return;
    }
    let (ctx, p1, repo) = project().await;
    new_chat(&ctx, &p1).await;
    let gone = repo.path().join("gone").to_string_lossy().into_owned();
    for path in [gone.as_str(), "", ".", "relative/dir"] {
        let project_id = register_project(&ctx, path).await;
        new_chat(&ctx, &project_id).await;
    }
    let (chat, worktree) = chat_with_worktree(&ctx, &p1, "clean").await;

    let removal = ctx.chat.chat_manager.archive_chat(&chat, true).await;

    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert!(!std::path::Path::new(&worktree).exists());
}
