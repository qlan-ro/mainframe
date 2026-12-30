//! A chat with no worktree of its own runs in its project's folder, which can
//! be a worktree (added as a project) or a folder inside one.
use super::*;

use crate::worktree_base_tests::{project, stored_chat};
use mainframe_types::chat::ChatStatus;

pub(super) fn git(cwd: &std::path::Path, args: &[&str]) {
    let out = std::process::Command::new("git")
        .args([
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@t.invalid",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "protocol.file.allow=always",
        ])
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
}

pub(super) async fn new_chat(ctx: &Arc<AppCtx>, project_id: &str) -> String {
    ctx.chat
        .chat_manager
        .create_chat(mainframe_types::chat::NewChat {
            project_id: project_id.to_owned(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap()
        .id
}

pub(super) async fn register_project(ctx: &Arc<AppCtx>, path: &str) -> String {
    let path = path.to_owned();
    ctx.core
        .db
        .call(move |d| d.projects.create(&path, None))
        .await
        .unwrap()
        .id
}

/// Chat A (project P1) owns worktree W; project P2 is registered at `W/<sub>`
/// and chat B runs in it. Returns (ctx, p1, chat A, W, chat B).
pub(super) async fn shared_through_project(
    sub: &str,
) -> (
    Arc<AppCtx>,
    String,
    String,
    String,
    String,
    tempfile::TempDir,
) {
    let (ctx, p1, repo) = project().await;
    std::fs::create_dir_all(repo.path().join("pkg")).unwrap();
    std::fs::write(repo.path().join("pkg/lib.rs"), "fn main() {}").unwrap();
    git(repo.path(), &["add", "pkg"]);
    git(repo.path(), &["commit", "-q", "-m", "pkg"]);
    let a = new_chat(&ctx, &p1).await;
    ctx.chat
        .chat_manager
        .enable_worktree(&a, "release", "shared")
        .await
        .unwrap();
    let wt = stored_chat(&ctx, &a).await.worktree_path.unwrap();
    let p2_path = if sub.is_empty() {
        wt.clone()
    } else {
        format!("{wt}/{sub}")
    };
    let p2 = register_project(&ctx, &p2_path).await;
    let b = new_chat(&ctx, &p2).await;
    assert_ne!(stored_chat(&ctx, &b).await.status, ChatStatus::Archived);
    (ctx, p1, a, wt, b, repo)
}

async fn archive_with_delete_keeps_worktree_used_by_project_chat(sub: &str) {
    let (ctx, _p1, a, wt, b, _repo) = shared_through_project(sub).await;

    let removal = ctx.chat.chat_manager.archive_chat(&a, true).await;

    let b_cwd = if sub.is_empty() {
        wt.clone()
    } else {
        format!("{wt}/{sub}")
    };
    assert!(
        std::path::Path::new(&b_cwd).exists(),
        "archive removed {wt} ({removal:?}) while open chat {b} runs in {b_cwd}"
    );
    assert_eq!(
        removal,
        Some(mainframe_services::workspace::WorktreeRemoval::InUse)
    );
}

#[tokio::test]
async fn archive_keeps_a_worktree_registered_as_another_project() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "archive_keeps_a_worktree_registered_as_another_project",
    ) {
        return;
    }
    archive_with_delete_keeps_worktree_used_by_project_chat("").await;
}

#[tokio::test]
async fn archive_keeps_a_worktree_holding_another_projects_directory() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "archive_keeps_a_worktree_holding_another_projects_directory",
    ) {
        return;
    }
    archive_with_delete_keeps_worktree_used_by_project_chat("pkg").await;
}

#[tokio::test]
async fn unforced_delete_route_refuses_a_worktree_another_project_runs_in() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "unforced_delete_route_refuses_a_worktree_another_project_runs_in",
    ) {
        return;
    }
    let (ctx, p1, a, wt, _b, _repo) = shared_through_project("").await;
    ctx.chat.chat_manager.archive_chat(&a, false).await;

    let body = axum::body::Bytes::from(serde_json::json!({ "worktreePath": wt }).to_string());
    let response = delete_worktree(
        State(ctx.clone()),
        Path(p1),
        Query(GitScopeQuery::default()),
        body,
    )
    .await;
    let (status, body) = read(response).await.unwrap();

    assert!(
        std::path::Path::new(&wt).exists(),
        "unforced delete removed it: {status} {body}"
    );
    assert_eq!(status, StatusCode::CONFLICT);
}

/// "Delete anyway" also runs `branch -D`, so the message it follows names every loss.
#[tokio::test]
async fn the_conflict_message_names_every_loss() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "the_conflict_message_names_every_loss",
    ) {
        return;
    }
    let (ctx, p1, repo) = project().await;
    let a = new_chat(&ctx, &p1).await;
    ctx.chat
        .chat_manager
        .enable_worktree(&a, "release", "topic")
        .await
        .unwrap();
    let wt = stored_chat(&ctx, &a).await.worktree_path.unwrap();
    let wt_path = std::path::Path::new(&wt);
    std::fs::write(wt_path.join("done.txt"), "committed work").unwrap();
    git(wt_path, &["add", "done.txt"]);
    git(wt_path, &["commit", "-q", "-m", "only on topic"]);
    git(
        wt_path,
        &["commit", "-q", "--allow-empty", "-m", "topic too"],
    );
    std::fs::write(wt_path.join("wip.txt"), "uncommitted").unwrap();
    ctx.chat.chat_manager.archive_chat(&a, false).await;

    let body = axum::body::Bytes::from(serde_json::json!({ "worktreePath": wt }).to_string());
    let (status, body) = read(
        delete_worktree(
            State(ctx.clone()),
            Path(p1.clone()),
            Query(GitScopeQuery::default()),
            body,
        )
        .await,
    )
    .await
    .unwrap();
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        body["error"],
        "Deleting this worktree would lose work: it has uncommitted changes in 1 file; branch topic has 2 commits that are nowhere else: “topic too” and 1 more."
    );
    drop(repo);
}
