//! Ignored files a worktree takes along when it is deleted: each is named, or a copy of it still opens.
use super::archive::{answer, open_file};
use super::delete::delete as delete_from_branch_menu;
use super::shared_project::{git, new_chat, register_project};
use super::space::{commit, delete as free_up, listed, old_session};
use super::*;

use crate::chat_test_support::{StubAdapter, StubHistory};
use crate::worktree_base_tests::{project, stored_chat};
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use std::path::{Path as FilePath, PathBuf};
use tower::ServiceExt as _;

async fn archive(
    ctx: &Arc<AppCtx>,
    chat: &str,
    body: Option<serde_json::Value>,
) -> serde_json::Value {
    let uri = format!("/api/chats/{chat}/archive?deleteWorktree=true");
    let body = body.map_or_else(axum::body::Body::empty, |body| body.to_string().into());
    let request = axum::http::Request::post(uri).body(body).unwrap();
    let app = crate::routes::chats::router().with_state(ctx.clone());
    let (status, body) = read(app.oneshot(request).await.unwrap()).await.unwrap();
    assert_eq!(status, StatusCode::OK, "{body}");
    body["data"]["worktree"].clone()
}

/// Every session says `text` from now on.
async fn every_session_says(ctx: &Arc<AppCtx>, text: &str) {
    let message = ChatMessage {
        id: "m1".into(),
        chat_id: "any".into(),
        r#type: ChatMessageType::Assistant,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: text.into(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-01-01T00:00:00Z".into(),
        metadata: None,
    };
    let history = Arc::new(StubHistory::new(vec![vec![message]]));
    let adapter = StubAdapter::with_history("claude", history);
    ctx.core.adapter_registry.register(adapter);
    let list = |d: &mainframe_db::DatabaseManager| d.chats.list_all();
    for chat in ctx.core.db.call(list).await.unwrap() {
        // Only a session that ran has a transcript.
        ctx.chat.chat_manager.start_chat(&chat.id).await;
    }
    let sql = "UPDATE chats SET updated_at = '2020-01-01T00:00:00.000Z'";
    let run = move |d: &mainframe_db::DatabaseManager| Ok(d.connection().execute(sql, [])?);
    ctx.core.db.call(run).await.unwrap();
}

fn write(root: &FilePath, file: &str, text: &str) {
    let path = root.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

async fn session_in_worktree(ctx: &Arc<AppCtx>, project: &str, branch: &str) -> (String, PathBuf) {
    let chat = new_chat(ctx, project).await;
    let manager = &ctx.chat.chat_manager;
    manager
        .enable_worktree(&chat, "release", branch)
        .await
        .unwrap();
    let path = stored_chat(ctx, &chat).await.worktree_path.unwrap();
    (chat, path.into())
}

/// The text the file opens with, or null when it doesn't.
async fn text_of(ctx: &Arc<AppCtx>, project: &str, chat: &str, path: &str) -> serde_json::Value {
    open_file(ctx, project, chat, path).await.1["data"]["content"].clone()
}

#[tokio::test]
async fn an_archive_and_the_branch_menu_keep_a_worktree_until_its_lost_files_were_named() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "an_archive_and_the_branch_menu_keep_a_worktree_until_its_lost_files_were_named",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    write(repo.path(), ".gitignore", "*.db\n");
    commit(repo.path(), "base");
    let (chat, worktree) = session_in_worktree(&ctx, &project, "numbers").await;
    let seen = answer(&ctx, &chat).await["changedCopies"].clone();
    assert_eq!(seen, serde_json::json!([]));

    // The session writes it after the person was asked.
    write(&worktree, "results.db", "rows");
    let from_older_client = None;
    let as_seen = Some(serde_json::json!({ "changedCopies": seen }));
    for body in [from_older_client, as_seen] {
        assert_eq!(archive(&ctx, &chat, body).await, "ignored_files");
        assert!(worktree.join("results.db").exists());
        ctx.chat.chat_manager.unarchive_chat(&chat);
    }

    let menu = serde_json::json!({ "worktreePath": worktree });
    let (status, body) = delete_from_branch_menu(&ctx, &project, menu).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let says = body["error"].as_str().unwrap();
    assert!(says.contains("results.db"), "{says}");
    let menu =
        serde_json::json!({ "worktreePath": worktree, "acknowledged": body["confirmToken"] });
    write(&worktree, "later.db", "rows");
    let (status, _) = delete_from_branch_menu(&ctx, &project, menu).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(worktree.join("results.db").exists());

    let named = answer(&ctx, &chat).await["changedCopies"].clone();
    assert_eq!(named, serde_json::json!(["later.db", "results.db"]));
    let body = serde_json::json!({ "changedCopies": named });
    assert_eq!(archive(&ctx, &chat, Some(body)).await, "removed");
    assert!(!worktree.exists());
}

#[tokio::test]
async fn a_file_that_appears_after_the_branch_menu_s_last_check_keeps_the_worktree() {
    use super::delete_guard::{Refusal, forced, remove, review};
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
async fn a_linked_page_in_a_build_folder_stays_and_what_else_is_linked_there_is_named() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_linked_page_in_a_build_folder_stays_and_what_else_is_linked_there_is_named",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    write(repo.path(), ".gitignore", "target/\n*.pem\n");
    commit(repo.path(), "base");
    let (chat, worktree) = old_session(&ctx, &project, "bench").await;
    write(&worktree, "target/report/index.html", "12 ms");
    write(&worktree, "target/release/app", "binary");
    write(&worktree, "key.pem", "private");
    super::space::age(&worktree);
    assert_eq!(listed(&ctx).await["bench"], "key.pem changed here");
    std::fs::remove_file(worktree.join("key.pem")).unwrap();
    every_session_says(
        &ctx,
        "See target/report/index.html, and start target/release/app.",
    )
    .await;

    let check = answer(&ctx, &chat).await;
    assert_eq!(check["linkedFiles"][0]["path"], "target/report/index.html");
    let named = serde_json::json!(["target/release/app"]);
    assert_eq!(check["changedCopies"], named);
    let body = serde_json::json!({ "changedCopies": [] });
    assert_eq!(archive(&ctx, &chat, Some(body)).await, "ignored_files");
    ctx.chat.chat_manager.unarchive_chat(&chat);

    // "Free up space" names nothing before it deletes, but a program can be built again.
    write(&worktree, "target/prod.env", "KEY=2");
    super::space::age(&worktree);
    let text = "See target/report/index.html and target/prod.env, then start target/release/app.";
    every_session_says(&ctx, text).await;
    assert_eq!(listed(&ctx).await["bench"], "target/prod.env changed here");
    let (status, _) = free_up(&ctx, worktree.to_str().unwrap()).await;
    assert_eq!(status, StatusCode::CONFLICT);
    std::fs::remove_file(worktree.join("target/prod.env")).unwrap();
    assert_eq!(listed(&ctx).await["bench"], serde_json::Value::Null);
    let (status, body) = free_up(&ctx, worktree.to_str().unwrap()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let page = "target/report/index.html";
    assert_eq!(text_of(&ctx, &project, &chat, page).await, "12 ms");
}

#[tokio::test]
async fn each_deleted_worktree_of_a_session_keeps_its_own_copies() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "each_deleted_worktree_of_a_session_keeps_its_own_copies",
    ) {
        return;
    }
    let (ctx, project, repo) = project().await;
    write(repo.path(), ".gitignore", "qa/\n");
    commit(repo.path(), "base");
    let chat = new_chat(&ctx, &project).await;
    every_session_says(&ctx, "See qa/report.html and qa/first.html.").await;
    let mut links = Vec::new();
    for name in ["first", "second"] {
        let worktree = repo.path().join(".worktrees").join(name);
        let path = worktree.to_str().unwrap().to_owned();
        git(repo.path(), &["worktree", "add", "-q", "-b", name, &path]);
        write(&worktree, "qa/report.html", name);
        write(&worktree, &format!("qa/{name}.html"), name);
        let (id, at) = (chat.clone(), path.clone());
        let sql = "UPDATE chats SET worktree_path = ?1 WHERE id = ?2";
        let bind =
            move |d: &mainframe_db::DatabaseManager| Ok(d.connection().execute(sql, (at, id))?);
        ctx.core.db.call(bind).await.unwrap();
        let request = |token: &serde_json::Value| serde_json::json!({ "worktreePath": path, "acknowledged": token });
        let null = serde_json::Value::Null;
        let (_, asked) = delete_from_branch_menu(&ctx, &project, request(&null)).await;
        let token = request(&asked["confirmToken"]);
        let (status, body) = delete_from_branch_menu(&ctx, &project, token).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        links.push(format!("{path}/qa/report.html"));
    }
    for (path, text) in [
        (links[0].as_str(), "first"),
        (&links[1], "second"),
        ("qa/report.html", "second"),
        ("qa/first.html", "first"),
    ] {
        assert_eq!(text_of(&ctx, &project, &chat, path).await, text, "{path}");
    }
}

#[tokio::test]
async fn a_kept_file_opens_by_the_project_s_own_path_and_by_the_one_behind_its_symlink() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_kept_file_opens_by_the_project_s_own_path_and_by_the_one_behind_its_symlink",
    ) {
        return;
    }
    let (ctx, _, repo) = project().await;
    write(repo.path(), ".gitignore", "qa/\n");
    commit(repo.path(), "base");
    let elsewhere = tempfile::tempdir().unwrap();
    let alias = elsewhere.path().join("project");
    std::os::unix::fs::symlink(repo.path(), &alias).unwrap();
    let project = register_project(&ctx, alias.to_str().unwrap()).await;
    let (chat, stored) = old_session(&ctx, &project, "report").await;
    assert!(stored.starts_with(&alias), "{stored:?}");
    let lead = new_chat(&ctx, &project).await;
    let (id, by) = (chat.clone(), lead.clone());
    let sql = "UPDATE chats SET created_by_chat_id = ?1 WHERE id = ?2";
    let ask = move |d: &mainframe_db::DatabaseManager| Ok(d.connection().execute(sql, (by, id))?);
    ctx.core.db.call(ask).await.unwrap();
    write(&stored, "qa/a.html", "by the stored path");
    write(&stored, "qa/b.html", "by the real path");
    super::space::age(&stored);
    let real = std::fs::canonicalize(&stored).unwrap();
    let links = [
        (stored.join("qa/a.html"), "by the stored path"),
        (real.join("qa/b.html"), "by the real path"),
    ];
    let text = links.iter().map(|(link, _)| format!("{} ", link.display()));
    every_session_says(&ctx, &text.collect::<String>()).await;

    let (status, body) = free_up(&ctx, real.to_str().unwrap()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    for session in [&chat, &lead] {
        for (link, text) in &links {
            let link = link.to_str().unwrap();
            assert_eq!(text_of(&ctx, &project, session, link).await, *text);
        }
        let other = real.join("qa/a.html");
        let found = text_of(&ctx, &project, session, other.to_str().unwrap()).await;
        assert_eq!(found, "by the stored path");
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
        super::space::age(&path);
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
