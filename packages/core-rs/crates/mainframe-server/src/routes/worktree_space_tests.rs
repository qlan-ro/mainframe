//! What "Free up space…" lists, and that deleting never takes work along.
use super::shared_project::{git, new_chat, register_project};
use super::*;

use crate::worktree_base_tests::{project, stored_chat};
use mainframe_types::orchestration::TaskStatus;
use std::path::{Path as FilePath, PathBuf};
use std::time::{Duration, SystemTime};
use tower::ServiceExt as _;

async fn call(
    ctx: &Arc<AppCtx>,
    request: axum::http::Request<axum::body::Body>,
) -> (StatusCode, serde_json::Value) {
    let app = router().with_state(ctx.clone());
    read(app.oneshot(request).await.unwrap()).await.unwrap()
}

pub(super) async fn delete(ctx: &Arc<AppCtx>, path: &str) -> (StatusCode, serde_json::Value) {
    let body = serde_json::json!({ "path": path }).to_string();
    let request = axum::http::Request::post("/api/worktrees/delete").body(body.into());
    call(ctx, request.unwrap()).await
}

async fn space(ctx: &Arc<AppCtx>, query: &str) -> serde_json::Value {
    let uri = format!("/api/worktrees/space{query}");
    let request = axum::http::Request::get(uri).body(axum::body::Body::empty());
    let (status, body) = call(ctx, request.unwrap()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["data"].clone()
}

/// Asks as the app does: once with `query`, and again while the folders are read.
async fn measured(ctx: &Arc<AppCtx>, query: &str) -> serde_json::Value {
    let mut report = space(ctx, query).await;
    while report["measuring"] == true {
        tokio::task::yield_now().await;
        report = space(ctx, "").await;
    }
    report["worktrees"].clone()
}

/// By title: the reason a worktree stays, or null.
pub(super) async fn listed(ctx: &Arc<AppCtx>) -> serde_json::Map<String, serde_json::Value> {
    *ctx.chat.worktree_space.0.lock().unwrap() = Default::default();
    let row = |row: &serde_json::Value| {
        (
            row["title"].as_str().unwrap().to_owned(),
            row["stays"]["reason"].clone(),
        )
    };
    let rows = measured(ctx, "").await;
    rows.as_array().unwrap().iter().map(row).collect()
}

#[tokio::test]
async fn a_reading_that_fails_is_said_once_and_only_a_retry_starts_another() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_reading_that_fails_is_said_once_and_only_a_retry_starts_another",
    ) {
        return;
    }
    let (ctx, project, _repo) = project().await;
    old_session(&ctx, &project, "saved").await;
    let rename = async |from: &str, to: &str| {
        let sql = format!("ALTER TABLE {from} RENAME TO {to}");
        let run = move |d: &mainframe_db::DatabaseManager| Ok(d.connection().execute(&sql, [])?);
        ctx.core.db.call(run).await.unwrap();
    };
    rename("chats", "gone").await;
    let failed = tokio::time::timeout(Duration::from_secs(30), measured(&ctx, "?fresh=true"));
    assert!(failed.await.unwrap().is_null());
    rename("gone", "chats").await;
    assert!(measured(&ctx, "").await.is_null());
    let again = measured(&ctx, "?fresh=true").await;
    assert_eq!(again.as_array().unwrap().len(), 1);
}

pub(super) fn age(folder: &FilePath) {
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.join("objects").exists() {
            continue;
        }
        if path.is_dir() {
            age(&path);
        } else {
            let file = std::fs::File::options().append(true).open(path).unwrap();
            let long_ago = SystemTime::now() - Duration::from_secs(30 * 24 * 60 * 60);
            file.set_modified(long_ago).unwrap();
        }
    }
}

/// A session with a worktree nobody touched for a month.
pub(super) async fn old_session(
    ctx: &Arc<AppCtx>,
    project: &str,
    title: &'static str,
) -> (String, PathBuf) {
    let chat = new_chat(ctx, project).await;
    let manager = &ctx.chat.chat_manager;
    manager
        .enable_worktree(&chat, "release", title)
        .await
        .unwrap();
    let path = PathBuf::from(stored_chat(ctx, &chat).await.worktree_path.unwrap());
    let id = chat.clone();
    let sql = "UPDATE chats SET title = ?1, updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?2";
    let write = move |d: &mainframe_db::DatabaseManager| {
        d.connection().execute(sql, (title, id))?;
        Ok(())
    };
    ctx.core.db.call(write).await.unwrap();
    age(&path);
    (chat, path)
}

pub(super) fn commit(cwd: &FilePath, file: &str) {
    std::fs::write(cwd.join(file), file).unwrap();
    git(cwd, &["add", "."]);
    git(cwd, &["commit", "-q", "-m", file]);
    age(cwd);
}

#[tokio::test]
async fn only_old_worktrees_whose_work_is_on_a_branch_can_go_and_their_branch_stays() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "only_old_worktrees_whose_work_is_on_a_branch_can_go_and_their_branch_stays",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    std::fs::create_dir(repo.path().join("app")).unwrap();
    std::fs::write(repo.path().join("app/main.txt"), "app").unwrap();
    std::fs::write(
        repo.path().join(".gitignore"),
        ".env\ndata/\n*.db\n.DS_Store\n",
    )
    .unwrap();
    commit(repo.path(), "base");
    std::fs::write(repo.path().join(".env"), "KEY=1").unwrap();
    // The same repository again, as a project in a subfolder.
    let app = register_project(&ctx, repo.path().join("app").to_str().unwrap()).await;

    let (saved, saved_at) = old_session(&ctx, &app, "saved").await;
    commit(&saved_at, "only-on-this-branch");
    std::fs::write(saved_at.join(".env"), "KEY=1").unwrap();
    std::fs::write(saved_at.join(".DS_Store"), "icons").unwrap();
    age(&saved_at);
    let (_, dirty) = old_session(&ctx, &project, "dirty").await;
    std::fs::write(dirty.join("new"), "work").unwrap();
    age(&dirty);
    let (_, detached) = old_session(&ctx, &project, "detached").await;
    git(&detached, &["checkout", "-q", "--detach"]);
    commit(&detached, "nowhere-else");
    let (_, env) = old_session(&ctx, &project, "env").await;
    std::fs::write(env.join(".env"), "KEY=2").unwrap();
    age(&env);
    let (_, named) = old_session(&ctx, &project, "named").await;
    std::fs::write(named.join(".worktreeinclude"), "local.json\n").unwrap();
    commit(&named, "which-files-to-copy");
    std::fs::write(named.join(".env"), "KEY=2").unwrap();
    age(&named);
    let (_, database) = old_session(&ctx, &project, "database").await;
    std::fs::write(database.join("app/dev.db"), "rows").unwrap();
    age(&database);
    let (_, many) = old_session(&ctx, &project, "many").await;
    std::fs::create_dir(many.join("data")).unwrap();
    for n in 0..30 {
        std::fs::write(many.join(format!("data/{n}.csv")), "rows").unwrap();
    }
    age(&many);
    let (_, fresh) = old_session(&ctx, &project, "fresh").await;
    std::fs::write(fresh.join(".env"), "KEY=1").unwrap();
    // Not Mainframe's: outside the project's folder and without a session.
    let elsewhere = tempfile::tempdir().unwrap();
    let outside = elsewhere.path().join("outside");
    git(
        repo.path(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "by-hand",
            outside.to_str().unwrap(),
        ],
    );
    age(&outside);

    let rows = listed(&ctx).await;
    assert_eq!(
        serde_json::Value::Object(rows),
        serde_json::json!({
            "saved": null,
            "dirty": "1 file not committed",
            "detached": "1 commit on no branch",
            "env": ".env changed here",
            "named": ".env changed here",
            "database": "app/dev.db changed here",
            "many": "data/ changed here",
            "fresh": "used this week",
            "outside": null,
        })
    );

    for kept in [&dirty, &detached, &env, &named, &database, &many, &fresh] {
        let (status, body) = delete(&ctx, kept.to_str().unwrap()).await;
        assert_eq!(status, StatusCode::CONFLICT, "{body}");
        assert!(kept.join(".git").exists());
    }
    // A file written after the list was read keeps its worktree.
    std::fs::write(saved_at.join("late"), "late").unwrap();
    assert_eq!(
        delete(&ctx, saved_at.to_str().unwrap()).await.0,
        StatusCode::CONFLICT
    );
    std::fs::remove_file(saved_at.join("late")).unwrap();

    for gone in [&saved_at, &std::fs::canonicalize(&outside).unwrap()] {
        let (status, body) = delete(&ctx, gone.to_str().unwrap()).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert!(!gone.exists());
    }
    git(repo.path(), &["show", "saved:only-on-this-branch"]);
    git(repo.path(), &["rev-parse", "by-hand"]);
    let left = ctx.chat.chat_manager.try_get_chat(&saved).unwrap().unwrap();
    assert_eq!(left.worktree_missing, Some(true));
    assert_eq!(
        delete(&ctx, saved_at.to_str().unwrap()).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn a_project_folder_and_a_running_sub_agent_keep_their_worktree() {
    let (ctx, _, chat, path, _, _repo) = shared_project::shared_through_project("pkg").await;
    age(FilePath::new(&path));
    for reason in ["a project’s folder", "a session works in it"] {
        assert_eq!(listed(&ctx).await.values().next().unwrap(), reason);
        assert_eq!(delete(&ctx, &path).await.0, StatusCode::CONFLICT);
        assert!(FilePath::new(&path).exists());
        archive::helper(&ctx, &chat, TaskStatus::Running).await;
    }
}
