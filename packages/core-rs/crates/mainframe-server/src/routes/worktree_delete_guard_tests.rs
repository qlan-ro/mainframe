//! What still keeps a worktree at the moment it would go.
use super::*;

#[tokio::test]
async fn a_file_that_appears_after_the_branch_menu_s_last_check_keeps_the_worktree() {
    use crate::routes::worktree::delete_guard::{Refusal, forced, remove, review};
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_file_that_appears_after_the_branch_menu_s_last_check_keeps_the_worktree",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    write(repo.path(), ".gitignore", "*.db\n");
    commit(repo.path(), "base");
    let (chat, worktree) = session_in_worktree(&ctx, &project, "numbers").await;
    ctx.chat.chat_manager.archive_chat(&chat, false).await;
    write(&worktree, "results.db", "rows");
    let root = repo.path().to_str().unwrap();
    let found = crate::routes::worktree::delete_target::registered_worktree(
        root,
        worktree.to_str().unwrap(),
        None,
    );
    let found = found.await.ok().unwrap();

    for late in [Some("later.db"), None] {
        let seen = review(&ctx, root, &found).await.ok().unwrap();
        let Err(Refusal::Loss { token, .. }) = forced(&seen, None) else {
            panic!("nothing named the files");
        };
        let force = forced(&seen, token.as_deref()).ok().unwrap();
        if let Some(file) = late {
            write(&worktree, file, "rows");
        }
        let removed = remove(root, &found, &seen, Default::default(), force).await;
        assert_eq!(removed.is_ok(), late.is_none());
        assert_eq!(worktree.exists(), late.is_some());
    }
}

#[tokio::test]
async fn worktrees_of_a_bare_repository_can_go_unless_they_have_files_of_their_own() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "worktrees_of_a_bare_repository_can_go_unless_they_have_files_of_their_own",
    ) {
        return;
    }
    let (ctx, _, repo) = project().await;
    write(repo.path(), ".gitignore", ".env\n");
    commit(repo.path(), "base");
    let home = tempfile::tempdir().unwrap();
    let bare = home.path().join("bare.git");
    let (from, to) = (repo.path().to_str().unwrap(), bare.to_str().unwrap());
    git(repo.path(), &["clone", "-q", "--bare", from, to]);
    let mut paths = Vec::new();
    for name in ["checkout", "same", "other"] {
        let path = home.path().join(name);
        let at = path.to_str().unwrap();
        git(&bare, &["worktree", "add", "-q", "-b", name, at]);
        write(&path, ".env", if name == "other" { "2" } else { "1" });
        super::super::space::age(&path);
        paths.push(path);
    }
    register_project(&ctx, paths[0].to_str().unwrap()).await;
    let expected = serde_json::json!({
        "checkout": "a project’s folder",
        "same": null,
        "other": ".env changed here",
    });
    assert_eq!(serde_json::Value::Object(listed(&ctx).await), expected);

    // The bare repository itself as the project: there is no other copy of any ignored file.
    let (ctx, _, _repo) = project().await;
    std::fs::remove_file(paths[0].join(".env")).unwrap();
    register_project(&ctx, bare.to_str().unwrap()).await;
    let expected = serde_json::json!({
        "checkout": null,
        "same": ".env changed here",
        "other": ".env changed here",
    });
    assert_eq!(serde_json::Value::Object(listed(&ctx).await), expected);
}
