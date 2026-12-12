use super::*;

use crate::worktree_base_tests::{project, stored_chat};

pub(super) async fn delete(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    request: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    let body = axum::body::Bytes::from(request.to_string());
    let response = delete_worktree(State(ctx.clone()), Path(project_id.to_owned()), body).await;
    read(response).await.unwrap()
}

#[tokio::test]
async fn a_delete_loses_work_only_when_sent_back_the_losses_it_named() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_delete_loses_work_only_when_sent_back_the_losses_it_named",
    ) {
        return;
    }
    let (ctx, project_id, _repo) = project().await;
    let chats = &ctx.chat.chat_manager;
    let chat = chats
        .create_chat(mainframe_types::chat::NewChat {
            project_id: project_id.clone(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    chats
        .enable_worktree(&chat.id, "release", "draft/topic")
        .await
        .unwrap();
    let worktree = stored_chat(&ctx, &chat.id).await.worktree_path.unwrap();
    let notes = std::path::Path::new(&worktree).join("notes.txt");
    std::fs::write(&notes, "mine").unwrap();

    let unforced = serde_json::json!({ "worktreePath": worktree });
    let (status, body) = delete(&ctx, &project_id, unforced).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        body["error"],
        "Deleting this worktree would lose work: open sessions still use it; it has uncommitted changes in 1 file."
    );
    assert!(notes.exists());

    let stale = serde_json::json!({ "worktreePath": worktree, "acknowledged": "Deleting this worktree would lose work: open sessions still use it." });
    let (status, _) = delete(&ctx, &project_id, stale).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(notes.exists());

    let shown = serde_json::json!({ "worktreePath": worktree, "acknowledged": body["error"] });
    let (status, _) = delete(&ctx, &project_id, shown).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!std::path::Path::new(&worktree).exists());
}

#[tokio::test]
async fn a_delete_removes_a_clean_worktree_that_no_open_chat_uses() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_delete_removes_a_clean_worktree_that_no_open_chat_uses",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    let worktree = repo.path().join(".worktrees/idle");
    let added = std::process::Command::new("git")
        .args(["worktree", "add", "-q", "-b", "idle"])
        .arg(&worktree)
        .current_dir(repo.path())
        .output()
        .unwrap();
    assert!(added.status.success(), "{added:?}");

    let request = serde_json::json!({ "worktreePath": worktree });
    let (status, _) = delete(&ctx, &project_id, request).await;

    assert_eq!(status, StatusCode::OK);
    assert!(!worktree.exists());
}

fn git(cwd: &std::path::Path, args: &[&str]) {
    let out = std::process::Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
}

fn commit(cwd: &std::path::Path, file: &str) {
    std::fs::write(cwd.join(file), file).unwrap();
    git(cwd, &["add", file]);
    git(cwd, &["commit", "-q", "-m", file]);
}

fn branch_exists(repo: &std::path::Path, branch: &str) -> bool {
    std::process::Command::new("git")
        .args([
            "show-ref",
            "--verify",
            "--quiet",
            &format!("refs/heads/{branch}"),
        ])
        .current_dir(repo)
        .status()
        .unwrap()
        .success()
}

#[tokio::test]
async fn an_acknowledgement_stops_counting_once_the_losses_grow() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "an_acknowledgement_stops_counting_once_the_losses_grow",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    let worktree = repo.path().join(".worktrees/topic");
    git(
        repo.path(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "topic",
            worktree.to_str().unwrap(),
        ],
    );
    commit(&worktree, "one.txt");
    let request = |acknowledged: &serde_json::Value| serde_json::json!({ "worktreePath": worktree, "acknowledged": acknowledged });

    let (status, shown) = delete(&ctx, &project_id, request(&serde_json::Value::Null)).await;
    assert_eq!(status, StatusCode::CONFLICT);
    commit(&worktree, "two.txt");
    let (status, grown) = delete(&ctx, &project_id, request(&shown["error"])).await;
    assert_eq!(status, StatusCode::CONFLICT, "{grown}");
    assert_ne!(grown["error"], shown["error"]);
    assert!(worktree.exists() && branch_exists(repo.path(), "topic"));

    let (status, _) = delete(&ctx, &project_id, request(&grown["error"])).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!worktree.exists() && !branch_exists(repo.path(), "topic"));
}

#[tokio::test]
async fn a_delete_never_removes_a_named_branch_the_worktree_has_not_checked_out() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_delete_never_removes_a_named_branch_the_worktree_has_not_checked_out",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    git(repo.path(), &["branch", "bystander"]);
    let on_branch = repo.path().join(".worktrees/topic");
    git(
        repo.path(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "topic",
            on_branch.to_str().unwrap(),
        ],
    );
    let detached = repo.path().join(".worktrees/detached");
    git(
        repo.path(),
        &[
            "worktree",
            "add",
            "-q",
            "--detach",
            detached.to_str().unwrap(),
        ],
    );

    for worktree in [&on_branch, &detached] {
        let request = serde_json::json!({ "worktreePath": worktree, "branchName": "bystander" });
        let (status, body) = delete(&ctx, &project_id, request).await;
        assert_eq!(status, StatusCode::OK, "{}: {body}", worktree.display());
        assert!(!worktree.exists());
    }
    assert!(branch_exists(repo.path(), "bystander"));
    assert!(
        branch_exists(repo.path(), "topic"),
        "the request named another branch"
    );
}
