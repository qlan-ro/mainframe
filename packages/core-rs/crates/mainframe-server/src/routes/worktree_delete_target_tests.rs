//! Which directory a delete removes, and which chats it stops and tells.

use super::*;

use super::shared_project::{git, shared_through_project};
use crate::worktree_base_tests::project;
use mainframe_types::events::DaemonEvent;

async fn delete(
    ctx: &Arc<AppCtx>,
    project_id: &str,
    request: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    let body = axum::body::Bytes::from(request.to_string());
    read(
        delete_worktree(
            State(ctx.clone()),
            Path(project_id.to_owned()),
            Query(GitScopeQuery::default()),
            body,
        )
        .await,
    )
    .await
    .unwrap()
}

/// A registered worktree path that now links to another repository's worktree names that one, not ours.
#[tokio::test]
async fn a_registered_path_linking_to_another_repositorys_worktree_is_refused() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_registered_path_linking_to_another_repositorys_worktree_is_refused",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    let (_other_ctx, _other_id, other) = project().await;
    let foreign = other.path().join("foreign");
    git(
        other.path(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "theirs",
            foreign.to_str().unwrap(),
        ],
    );
    std::fs::write(foreign.join("work.txt"), "theirs").unwrap();
    let ours = repo.path().join(".worktrees/topic");
    git(
        repo.path(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "topic",
            ours.to_str().unwrap(),
        ],
    );
    std::fs::remove_dir_all(&ours).unwrap();
    std::os::unix::fs::symlink(&foreign, &ours).unwrap();

    let request = serde_json::json!({ "worktreePath": ours });
    let (status, first) = delete(&ctx, &project_id, request.clone()).await;
    let mut acknowledged = request;
    acknowledged["acknowledged"] = first["confirmToken"].clone();
    let (again, body) = delete(&ctx, &project_id, acknowledged).await;

    assert_eq!(status, StatusCode::BAD_REQUEST, "{first}");
    assert_eq!(again, StatusCode::BAD_REQUEST, "{body}");
    assert!(foreign.join("work.txt").exists());
}

/// Two registrations resolving to one directory leave it unclear which worktree and branch a delete means.
#[tokio::test]
async fn a_path_two_registrations_resolve_to_is_refused() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_path_two_registrations_resolve_to_is_refused",
    ) {
        return;
    }
    let (ctx, project_id, repo) = project().await;
    let (a, b) = (
        repo.path().join(".worktrees/a"),
        repo.path().join(".worktrees/b"),
    );
    for (path, branch) in [(&a, "a"), (&b, "b")] {
        git(
            repo.path(),
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                branch,
                path.to_str().unwrap(),
            ],
        );
    }
    std::fs::write(b.join("work.txt"), "b's work").unwrap();
    std::fs::remove_dir_all(&a).unwrap();
    std::os::unix::fs::symlink(&b, &a).unwrap();

    for named in [&a, &b] {
        let request = serde_json::json!({ "worktreePath": named });
        let (status, first) = delete(&ctx, &project_id, request.clone()).await;
        let mut acknowledged = request;
        acknowledged["acknowledged"] = first["confirmToken"].clone();
        let (again, body) = delete(&ctx, &project_id, acknowledged).await;

        assert_eq!(
            status,
            StatusCode::BAD_REQUEST,
            "{}: {first}",
            named.display()
        );
        assert_eq!(
            again,
            StatusCode::BAD_REQUEST,
            "{}: {body}",
            named.display()
        );
        assert!(b.join("work.txt").exists());
    }
}

/// A chat of another project, running in a folder inside the worktree, is named, stopped and told.
#[tokio::test]
async fn an_acknowledged_delete_tells_every_chat_it_named() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "an_acknowledged_delete_tells_every_chat_it_named",
    ) {
        return;
    }
    let (ctx, p1, a, wt, b, _repo) = shared_through_project("pkg").await;
    ctx.chat.chat_manager.archive_chat(&a, false).await;
    let adapter = crate::chat_test_support::StubAdapter::live("claude");
    ctx.core.adapter_registry.register(adapter.clone());
    ctx.chat.chat_manager.start_chat(&b).await;
    assert!(
        ctx.chat.chat_manager.is_chat_running(&b),
        "premise: live session"
    );
    let request = serde_json::json!({ "worktreePath": wt });

    let (status, refused) = delete(&ctx, &p1, request.clone()).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        refused["error"],
        "Deleting this worktree would lose work: 1 open session still uses it."
    );
    let mut events = ctx.core.broadcast.subscribe();
    let mut acknowledged = request;
    acknowledged["acknowledged"] = refused["confirmToken"].clone();
    let (status, body) = delete(&ctx, &p1, acknowledged).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(!std::path::Path::new(&wt).exists());
    assert!(
        !ctx.chat.chat_manager.is_chat_running(&b),
        "chat {b}'s session still runs in the deleted directory"
    );

    let mut told = false;
    while let Ok(event) = events.try_recv() {
        told |= matches!(event, DaemonEvent::ChatUpdated { chat, .. } if chat.id == b);
    }
    assert!(
        told,
        "chat {b} in another project was not told its directory is gone"
    );
}
