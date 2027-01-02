//! Archiving what agents started, end to end: asked for by a bot, and after a week alone.
use std::os::unix::fs::PermissionsExt as _;

use chrono::{DateTime, TimeDelta, Utc};
use mainframe_orchestration::ports::TaskStore as _;
use mainframe_types::adapter::DetectedPrSource;
use mainframe_types::chat::NewChat;
use mainframe_types::orchestration::TaskDelivery;
use mainframe_types::time::to_iso8601;
use serde_json::{Value, json};

use super::super::support::{Handoff, until};
use super::*;
use crate::wiring::weekly_archive::archive_untouched;

fn created_pr(number: i64) -> DetectedPr {
    DetectedPr {
        url: format!("https://github.com/acme/app/pull/{number}"),
        owner: "acme".into(),
        repo: "app".into(),
        number,
        source: DetectedPrSource::Created,
    }
}

async fn execute(h: &Handoff, sql: &'static str, args: Vec<String>) {
    let write = h.ctx.core.db.call(move |db| {
        let args = rusqlite::params_from_iter(args);
        Ok(db.connection().execute(sql, args)?)
    });
    assert_eq!(write.await.unwrap(), 1);
}

fn status(h: &Handoff, chat_id: &str) -> ChatStatus {
    h.ctx.chat.chat_manager.get_chat(chat_id).unwrap().status
}

/// The parent, mid-turn, as its project's coordinator.
async fn coordinator() -> Handoff {
    let h = Handoff::parent(false, None).await;
    let chat = h.ctx.chat.chat_manager.get_chat(&h.parent).unwrap();
    let bound = h.ctx.core.db.call(move |db| {
        let bots = db.project_bots.directory(&chat.project_id)?.bots;
        db.project_bots.bind_conversation(&bots[0].id, &chat.id)
    });
    assert_eq!(bound.await.unwrap(), h.parent);
    h
}

/// A session the parent started, last used at `used`, that created a pull request when `with_pr`.
async fn idle_session(h: &Handoff, used: DateTime<Utc>, with_pr: bool) -> String {
    let parent = h.ctx.chat.chat_manager.get_chat(&h.parent).unwrap();
    let made = h.ctx.core.db.call(move |db| {
        let chat = db.chats.create(&NewChat {
            project_id: parent.project_id,
            adapter_id: "claude".into(),
            ..Default::default()
        })?;
        db.chats.set_agent_lineage(&chat.id, &parent.id, None)?;
        if with_pr {
            db.chats.add_detected_prs(&chat.id, &[created_pr(7)])?;
        }
        Ok(chat.id)
    });
    let id = made.await.unwrap();
    let sql = "UPDATE chats SET updated_at = ?1 WHERE id = ?2";
    execute(h, sql, vec![to_iso8601(used), id.clone()]).await;
    id
}

/// An archive whose `gh`, kept in `bin`, runs `script`.
fn with_gh(h: &Handoff, bin: &tempfile::TempDir, script: &str) -> FinishedSessions {
    let gh = bin.path().join("gh");
    std::fs::write(&gh, format!("#!/bin/sh\n{script}\n")).unwrap();
    std::fs::set_permissions(&gh, std::fs::Permissions::from_mode(0o755)).unwrap();
    let path = ResolvedPath::from_value(format!("{}:/usr/bin:/bin", bin.path().display()));
    let chats = Arc::clone(&h.ctx.chat.chat_manager);
    FinishedSessions::new(chats, h.ctx.core.db.clone(), path)
}

async fn archive_with_gh(h: &Handoff, chat_id: &str, script: &str) -> Result<(), PortError> {
    let bin = tempfile::tempdir().unwrap();
    let sessions = with_gh(h, &bin, script);
    let closed = SessionArchive::closed_prs(&sessions, chat_id).await?;
    sessions.archive_finished(chat_id, &closed).await
}

async fn call_archive(h: &Handoff, chat_id: &str) -> Value {
    h.call(&h.parent, "chat_archive", json!({ "chatIds": [chat_id] }))
        .await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_bot_archives_what_it_started_and_a_follow_up_brings_it_back_and_reports() {
    let h = coordinator().await;
    let args = json!({"prompt": "Build it", "adapterId": "claude"});
    let out = h.call(&h.parent, "chat_launch", args).await;
    let started = out["chatId"].as_str().unwrap().to_owned();
    until(|| h.live().turn_running(&started)).await;
    let first = h.store.awaited(&h.parent).await.unwrap().remove(0);

    let working = call_archive(&h, &started).await;
    assert_eq!(working["archived"], json!([]), "{working}");

    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    h.end_turn(&started);
    until(|| h.result_sends(&first.id) == 1).await;
    h.task_until(&first.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    until(|| h.live().turn_running(&h.parent)).await;
    let done = call_archive(&h, &started).await;
    assert_eq!(done["archived"], json!([started]), "{done}");
    assert_eq!(status(&h, &started), ChatStatus::Archived);

    // The user reads it, which loads it as archived.
    h.ctx.chat.chat_manager.load_chat(&started).await;
    let more = json!({ "chatId": started, "message": "One more thing" });
    let sent = h.call(&h.parent, "chat_send", more).await;
    assert_eq!(
        (&sent["delivery"], &sent["reportBack"]),
        (&json!("started"), &json!(true))
    );
    assert_eq!(status(&h, &started), ChatStatus::Active);
    until(|| h.live().turn_running(&started)).await;
    let second = h.store.awaited(&h.parent).await.unwrap().remove(0);
    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    h.end_turn(&started);
    until(|| h.result_sends(&second.id) == 1).await;
}

/// As when it arrives while the bot works: steered in, it only counts as received at the turn's end.
#[tokio::test(flavor = "multi_thread")]
async fn a_bot_archives_a_session_whose_result_is_still_on_its_way_and_gets_that_result() {
    let h = coordinator().await;
    let session = idle_session(&h, Utc::now(), false).await;
    let sql = "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, role, status, depth, \
               summary, delivery, created_at, updated_at) \
               VALUES ('report_1', ?1, ?2, 'session', 'completed', 0, 'One file', 'owed', '', '')";
    execute(&h, sql, vec![h.parent.clone(), session.clone()]).await;

    let done = call_archive(&h, &session).await;

    assert_eq!(done["archived"], json!([session]), "{done}");
    assert_eq!(done["results"][0]["summary"], "One file");
    let report = h.task("report_1").await;
    assert_eq!(report.delivery, TaskDelivery::Acknowledged);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_stays_while_its_app_runs() {
    let h = Handoff::parent(false, None).await;
    let tree = tempfile::tempdir().unwrap();
    let folder = tree.path().to_string_lossy().into_owned();
    let session = idle_session(&h, Utc::now(), false).await;
    let sql = "UPDATE chats SET worktree_path = ?1 WHERE id = ?2";
    execute(&h, sql, vec![folder.clone(), session.clone()]).await;
    let project = h
        .ctx
        .chat
        .chat_manager
        .get_chat(&session)
        .unwrap()
        .project_id;
    let app = h.ctx.infra.launch_registry.get_or_create(&project, &folder);
    let config = serde_json::from_value(json!({
        "name": "app", "runtimeExecutable": "sleep", "runtimeArgs": ["60"], "port": null, "url": null
    }));
    app.start(&config.unwrap()).await.unwrap();

    let refused = archive_with_gh(&h, &session, "exit 1").await.unwrap_err();
    assert!(refused.to_string().contains("still runs"), "{refused}");
    app.stop("app").await;
    archive_with_gh(&h, &session, "exit 1").await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_bots_own_conversation_is_never_archived() {
    let h = coordinator().await;
    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    let sql = "UPDATE chats SET created_by_chat_id = 'x' WHERE id = ?1";
    execute(&h, sql, vec![h.parent.clone()]).await;
    let refused = archive_with_gh(&h, &h.parent, "exit 1").await.unwrap_err();
    assert!(
        refused.to_string().contains("bot’s conversation"),
        "{refused}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_whose_folder_is_gone_is_not_restored() {
    let h = coordinator().await;
    let session = idle_session(&h, Utc::now(), false).await;
    let sql = "UPDATE chats SET status = 'archived', worktree_path = '/gone/tree' WHERE id = ?1";
    execute(&h, sql, vec![session.clone()]).await;
    let args = json!({ "chatId": session, "message": "Go on" });
    let refused = h.reply(&h.parent, "chat_send", args).await;
    let text = refused["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("its folder is gone"), "{text}");
    assert_eq!(status(&h, &session), ChatStatus::Archived);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_that_moved_away_is_not_restored() {
    let h = coordinator().await;
    let session = idle_session(&h, Utc::now(), false).await;
    let sql = "INSERT INTO session_moves \
               (chat_id, move_id, worker_id, project_id, fingerprint, committed_at, left_out) \
               VALUES (?1, 'm', 'w', 'p', 'f', '', '[]')";
    execute(&h, sql, vec![session.clone()]).await;
    let sql = "UPDATE chats SET status = 'archived' WHERE id = ?1";
    execute(&h, sql, vec![session.clone()]).await;
    let args = json!({ "chatId": session, "message": "Go on" });
    let refused = h.reply(&h.parent, "chat_send", args).await;
    let text = refused["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("moved to another worker"), "{text}");
    assert_eq!(status(&h, &session), ChatStatus::Archived);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_week_alone_archives_a_session_unless_something_is_open() {
    let h = Handoff::parent(false, None).await;
    let now = Utc::now();
    let week = TimeDelta::days(7);
    let due = idle_session(&h, now - week, false).await;
    let recent = idle_session(&h, now - week + TimeDelta::seconds(1), false).await;
    let unmerged = idle_session(&h, now - week, true).await;
    let pinned = idle_session(&h, now - week, false).await;
    let sql = "UPDATE chats SET pinned = 1 WHERE id = ?1";
    execute(&h, sql, vec![pinned.clone()]).await;
    let owing = idle_session(&h, now - week, false).await;
    let sql = "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, role, status, depth, \
               delivery, created_at, updated_at) \
               VALUES ('report_1', ?1, ?2, 'session', 'completed', 0, 'owed', '', '')";
    execute(&h, sql, vec![h.parent.clone(), owing.clone()]).await;
    let users = idle_session(&h, now - week, false).await;
    let sql = "UPDATE chats SET created_by_chat_id = NULL WHERE id = ?1";
    execute(&h, sql, vec![users.clone()]).await;

    let bin = tempfile::tempdir().unwrap();
    let sessions = with_gh(&h, &bin, r#"echo '{"state":"OPEN"}'"#);
    archive_untouched(&h.ctx, &sessions, now, Duration::ZERO).await;

    assert_eq!(status(&h, &due), ChatStatus::Archived);
    for (name, chat) in [
        ("recent", recent),
        ("unmerged", unmerged),
        ("pinned", pinned),
        ("owing", owing.clone()),
        ("the user's", users),
    ] {
        assert_ne!(status(&h, &chat), ChatStatus::Archived, "{name}");
    }
    let report = h.task("report_1").await;
    assert_eq!(report.delivery, TaskDelivery::Owed);
}

#[path = "finished_sessions_pr_tests.rs"]
mod pr;
