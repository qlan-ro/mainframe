use super::*;

use crate::worktree_base_tests::{project, stored_chat};

pub(super) async fn delete(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    request: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    let body = axum::body::Bytes::from(request.to_string());
    let response = delete_worktree(
        State(ctx.clone()),
        Path(project_id.to_owned()),
        Query(GitScopeQuery::default()),
        body,
    )
    .await;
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
        "Deleting this worktree would lose work: 1 open session still uses it; it has uncommitted changes in 1 file."
    );
    assert!(notes.exists());

    let text = serde_json::json!({ "worktreePath": worktree, "acknowledged": body["error"] });
    let (status, _) = delete(&ctx, &project_id, text).await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "the shown text is not the token"
    );
    assert!(notes.exists());

    let stale = serde_json::json!({ "worktreePath": worktree, "acknowledged": "0".repeat(64) });
    let (status, _) = delete(&ctx, &project_id, stale).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(notes.exists());

    let shown =
        serde_json::json!({ "worktreePath": worktree, "acknowledged": body["confirmToken"] });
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
    let (status, body) = delete(&ctx, &project_id, request).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["branchKept"], false);
    assert!(!worktree.exists());
}

/// The worktree goes, but a branch another checkout also has stays, and the answer says so.
#[tokio::test]
async fn a_delete_keeps_a_branch_another_checkout_has_and_says_so() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_delete_keeps_a_branch_another_checkout_has_and_says_so",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    let (first, second) = (
        repo.path().join(".worktrees/one"),
        repo.path().join(".worktrees/two"),
    );
    git(
        repo.path(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "twice",
            first.to_str().unwrap(),
        ],
    );
    let again = [
        "worktree",
        "add",
        "-q",
        "--force",
        second.to_str().unwrap(),
        "twice",
    ];
    git(repo.path(), &again);

    let request = serde_json::json!({ "worktreePath": first, "branchName": "twice" });
    let (status, body) = delete(&ctx, &project_id, request).await;

    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["branchKept"], true);
    assert!(!first.exists());
    assert!(second.exists());
    assert!(branch_exists(repo.path(), "twice"));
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
async fn an_acknowledgement_stops_matching_once_the_losses_change() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "an_acknowledgement_stops_matching_once_the_losses_change",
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
    std::fs::write(worktree.join("draft-a.txt"), "a").unwrap();
    let request = |acknowledged: &serde_json::Value| serde_json::json!({ "worktreePath": worktree, "acknowledged": acknowledged });
    let mut shown = delete(&ctx, &project_id, request(&serde_json::Value::Null))
        .await
        .1;

    let changes: [(&str, &dyn Fn()); 3] = [
        ("losses grew", &|| commit(&worktree, "two.txt")),
        ("dirty file replaced", &|| {
            std::fs::remove_file(worktree.join("draft-a.txt")).unwrap();
            std::fs::write(worktree.join("draft-b.txt"), "b").unwrap();
        }),
        ("unique commit amended", &|| {
            git(&worktree, &["commit", "-q", "--amend", "-m", "amended"])
        }),
    ];
    for (name, change) in changes {
        change();
        let (status, now) = delete(&ctx, &project_id, request(&shown["confirmToken"])).await;
        assert_eq!(status, StatusCode::CONFLICT, "{name}: {now}");
        assert_ne!(now["confirmToken"], shown["confirmToken"], "{name}");
        assert!(
            worktree.exists() && branch_exists(repo.path(), "topic"),
            "{name}"
        );
        shown = now;
    }

    let (status, _) = delete(&ctx, &project_id, request(&shown["confirmToken"])).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!worktree.exists() && !branch_exists(repo.path(), "topic"));
}

#[tokio::test]
async fn a_delete_naming_another_branch_removes_nothing() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_delete_naming_another_branch_removes_nothing",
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
        assert_eq!(
            status,
            StatusCode::CONFLICT,
            "{}: {body}",
            worktree.display()
        );
        assert!(
            worktree.exists(),
            "{}: the request named another branch",
            worktree.display()
        );
    }
    assert!(branch_exists(repo.path(), "bystander"));
    assert!(branch_exists(repo.path(), "topic"));
}
