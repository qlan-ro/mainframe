//! What an archive says and does with a worktree whose work is merged, and with sub-agents that worked in it.
use super::shared_project::{git, new_chat, register_project};
use super::*;

use crate::worktree_base_tests::{project, stored_chat};
use mainframe_services::workspace::{WorktreePaths, WorktreeRemoval, keep_files, linked_files};
use mainframe_types::chat::ChatStatus;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};

pub(super) async fn answer(ctx: &Arc<AppCtx>, chat: &str) -> serde_json::Value {
    let response = archive_check::check(State(ctx.clone()), Path(chat.to_owned()))
        .await
        .unwrap();
    read(response).await.unwrap().1["data"].clone()
}

fn commit(cwd: &std::path::Path, file: &str, subject: &str) {
    std::fs::write(cwd.join(file), subject).unwrap();
    git(cwd, &["add", "."]);
    git(cwd, &["commit", "-q", "-m", subject]);
}

async fn set_task(ctx: &Arc<AppCtx>, parent: &str, child: &str, status: TaskStatus) {
    let task = DelegatedTask {
        id: format!("task-{child}"),
        parent_chat_id: parent.into(),
        child_chat_id: child.into(),
        client_request_id: None,
        title: None,
        role: TaskRole::General,
        status,
        depth: 1,
        summary: None,
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Delivered,
        created_at: "t".into(),
        updated_at: "t".into(),
        completed_at: None,
        effort: None,
    };
    let write = move |d: &mainframe_db::DatabaseManager| match d.delegated_tasks.get(&task.id)? {
        Some(_) => d.delegated_tasks.update(&task),
        None => d.delegated_tasks.insert(&task),
    };
    ctx.core.db.call(write).await.unwrap();
}

/// A sub-agent of `parent` in the same worktree.
pub(super) async fn helper(ctx: &Arc<AppCtx>, parent: &str, status: TaskStatus) -> String {
    let parent_chat = stored_chat(ctx, parent).await;
    let child = new_chat(ctx, &parent_chat.project_id).await;
    let (id, by) = (child.clone(), parent.to_owned());
    let bind = move |d: &mainframe_db::DatabaseManager| {
        d.connection().execute(
            "UPDATE chats SET parent_chat_id = ?1, created_by_chat_id = ?1, worktree_path = ?2, \
             branch_name = ?3 WHERE id = ?4",
            (by, parent_chat.worktree_path, parent_chat.branch_name, id),
        )?;
        Ok(())
    };
    ctx.core.db.call(bind).await.unwrap();
    set_task(ctx, parent, &child, status).await;
    child
}

#[tokio::test]
async fn a_merged_session_goes_with_its_branch_and_finished_helper_but_not_under_a_running_one() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_merged_session_goes_with_its_branch_and_finished_helper_but_not_under_a_running_one",
    ) {
        return;
    }
    let (ctx, _, repo) = project().await;
    let app = repo.path().join("app");
    std::fs::create_dir_all(&app).unwrap();
    commit(repo.path(), "app/a.txt", "base");
    // The project is a folder inside the repository.
    let project = register_project(&ctx, app.to_str().unwrap()).await;
    let chat = new_chat(&ctx, &project).await;
    let manager = &ctx.chat.chat_manager;
    manager
        .enable_worktree(&chat, "release", "refunds")
        .await
        .unwrap();
    let path = stored_chat(&ctx, &chat).await.worktree_path.unwrap();
    let worktree = std::path::PathBuf::from(&path);
    commit(&worktree, "app/refund.txt", "Show refunds");
    let child = helper(&ctx, &chat, TaskStatus::Running).await;

    assert_eq!(
        answer(&ctx, &chat).await["reason"],
        "a sub-agent still works in it"
    );
    let removal = manager.try_archive_chat(&chat, true).await.unwrap();
    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(worktree.exists());
    manager.unarchive_chat(&chat);

    set_task(&ctx, &chat, &child, TaskStatus::Completed).await;
    let open = answer(&ctx, &chat).await;
    assert_eq!(open["unmerged"], serde_json::json!(["Show refunds"]));
    assert_eq!(
        (&open["keepBranch"], &open["helpers"]),
        (&true.into(), &1.into())
    );

    git(repo.path(), &["merge", "-q", "--squash", "refunds"]);
    git(repo.path(), &["commit", "-q", "-m", "Show refunds (#4)"]);
    let merged = answer(&ctx, &chat).await;
    assert!(merged["reason"].is_null(), "{merged}");
    assert_eq!(
        (&merged["keepBranch"], &merged["unmergedCount"]),
        (&false.into(), &0.into())
    );

    let removal = manager.try_archive_chat(&chat, true).await.unwrap();
    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert!(!worktree.exists());
    assert!(!mainframe_services::workspace::branch_exists(app.to_str().unwrap(), "refunds").await);
    assert_eq!(stored_chat(&ctx, &child).await.status, ChatStatus::Archived);
    manager.unarchive_chat(&chat);
    assert_ne!(stored_chat(&ctx, &child).await.status, ChatStatus::Archived);
}

#[tokio::test]
async fn an_unmerged_branch_a_stash_and_a_changed_env_are_named_or_stay() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "an_unmerged_branch_a_stash_and_a_changed_env_are_named_or_stay",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    commit(repo.path(), ".gitignore", ".env");
    std::fs::write(repo.path().join(".env"), "KEY=1").unwrap();
    let chat = new_chat(&ctx, &project).await;
    let manager = &ctx.chat.chat_manager;
    manager
        .enable_worktree(&chat, "release", "badge")
        .await
        .unwrap();
    let path = stored_chat(&ctx, &chat).await.worktree_path.unwrap();
    let worktree = std::path::Path::new(&path);
    commit(worktree, "badge.txt", "Round the badge count");
    std::fs::write(worktree.join("badge.txt"), "later").unwrap();
    git(worktree, &["stash", "-q"]);
    std::fs::write(worktree.join(".env"), "KEY=2").unwrap();

    let check = answer(&ctx, &chat).await;
    assert_eq!(check["changedCopies"], serde_json::json!([".env"]));
    assert_eq!(
        check["unmerged"],
        serde_json::json!(["Round the badge count"])
    );

    let report = worktree.join("qa/report.html");
    std::fs::create_dir(worktree.join("qa")).unwrap();
    std::fs::write(&report, "12 cases").unwrap();
    let lead = new_chat(&ctx, &project).await;
    let paths = WorktreePaths::of(&path, []).await.unwrap();
    let linked = linked_files(&paths, &["qa/report.html".into()]).await;
    let linked = linked.unwrap().kept;
    for (session, own) in [(&chat, true), (&lead, false)] {
        let kept = crate::own_files::kept_files_dir(&ctx.core.data_dir, session);
        keep_files(&paths, own, &linked, &kept).await.unwrap();
    }
    std::fs::remove_dir_all(worktree.join("qa")).unwrap();

    let named = [".env".to_owned()];
    let removal = manager.archive_chat_and_worktree(&chat, &named).await;
    assert_eq!(removal.unwrap(), Some(WorktreeRemoval::BranchKept));
    git(repo.path(), &["show", "badge:badge.txt"]);
    git(
        repo.path(),
        &[
            "diff",
            "--exit-code",
            "badge:.gitignore",
            "stash:.gitignore",
        ],
    );
    git(repo.path(), &["show", "stash:badge.txt"]);

    for file in ["qa/report.html", &format!("{path}/qa/report.html")] {
        kept_report_opens(&ctx, &project, &chat, file).await;
    }
    let (status, _) = open_file(&ctx, &project, &chat, "../../mainframe.db").await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    manager.unarchive_chat(&chat);
    manager.continue_in_project_root(&chat).await.unwrap();
    for file in ["qa/report.html", &format!("{path}/qa/report.html")] {
        kept_report_opens(&ctx, &project, &chat, file).await;
    }
    std::fs::create_dir(repo.path().join("qa")).unwrap();
    std::fs::write(repo.path().join("qa/report.html"), "newer").unwrap();
    let (_, body) = open_file(&ctx, &project, &chat, "qa/report.html").await;
    assert_eq!(body["data"]["content"], "newer");
    assert_ne!(body["data"]["kept"], true);

    let page = preview(&ctx, &project, &chat, &format!("{path}/qa/report.html")).await;
    assert!(page.contains("12 cases"), "{page}");

    let link = format!("{path}/qa/report.html");
    kept_report_opens(&ctx, &project, &lead, &link).await;
    let stranger = new_chat(&ctx, &project).await;
    assert_eq!(
        open_file(&ctx, &project, &stranger, &link).await.0,
        StatusCode::NOT_FOUND
    );
}

async fn kept_report_opens(ctx: &Arc<AppCtx>, project: &str, chat: &str, file: &str) {
    let (status, body) = open_file(ctx, project, chat, file).await;
    assert_eq!(status, StatusCode::OK, "{file}: {body}");
    assert_eq!(body["data"]["content"], "12 cases");
    assert_eq!(body["data"]["kept"], true);
    let copy = body["data"]["absolutePath"].as_str().unwrap();
    assert_eq!(std::fs::read_to_string(copy).unwrap(), "12 cases");
}

/// Opens the page and redeems its ticket, as a tab does.
async fn preview(ctx: &Arc<AppCtx>, project: &str, chat: &str, path: &str) -> String {
    use tower::ServiceExt as _;
    let app = crate::routes::workspace_html::router().with_state(ctx.clone());
    let post = async |uri: String, body: serde_json::Value| {
        let request = axum::http::Request::post(uri)
            .header("content-type", "application/json")
            .extension(axum::extract::ConnectInfo(std::net::SocketAddr::from((
                [127, 0, 0, 1],
                1,
            ))))
            .body(axum::body::Body::from(body.to_string()))
            .unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX).await;
        String::from_utf8(bytes.unwrap().to_vec()).unwrap()
    };
    let target = serde_json::json!({
        "projectId": project, "chatId": chat, "path": path, "purpose": "preview",
    });
    let grant = post("/api/workspace-html".into(), target).await;
    let grant: serde_json::Value = serde_json::from_str(&grant).unwrap();
    let id = grant["data"]["documentId"].as_str().expect("a document");
    let ticket = serde_json::json!({ "ticket": grant["data"]["ticket"] });
    post(format!("/api/workspace-html/{id}"), ticket).await
}

pub(super) async fn open_file(
    ctx: &Arc<AppCtx>,
    project: &str,
    chat: &str,
    path: &str,
) -> (StatusCode, serde_json::Value) {
    use tower::ServiceExt as _;
    let uri = format!("/api/projects/{project}/files?chatId={chat}&path={path}");
    let request = axum::http::Request::get(uri)
        .body(axum::body::Body::empty())
        .unwrap();
    let app = crate::routes::files::router().with_state(ctx.clone());
    read(app.oneshot(request).await.unwrap()).await.unwrap()
}

#[tokio::test]
async fn a_worktree_git_no_longer_lists_stays_with_a_reason() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_worktree_git_no_longer_lists_stays_with_a_reason",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    let chat = new_chat(&ctx, &project).await;
    let manager = &ctx.chat.chat_manager;
    manager
        .enable_worktree(&chat, "release", "lost")
        .await
        .unwrap();
    let path = stored_chat(&ctx, &chat).await.worktree_path.unwrap();
    std::fs::remove_dir_all(repo.path().join(".git/worktrees/lost")).unwrap();
    let reason = answer(&ctx, &chat).await["reason"].clone();
    assert!(
        reason.as_str().unwrap().contains("git doesn’t list it"),
        "{reason}"
    );
    let removal = manager.try_archive_chat(&chat, true).await.unwrap();
    assert!(!matches!(removal, Some(WorktreeRemoval::Removed)));
    assert!(std::path::Path::new(&path).exists());
}
