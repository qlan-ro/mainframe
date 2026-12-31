//! A started chat's report handed to the chat that started it, end to end.

use mainframe_orchestration::ports::TaskStore;
use std::sync::atomic::Ordering;

use mainframe_types::chat::ChatStatus;
use mainframe_types::events::DaemonEvent;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskStatus};
use serde_json::{Value, json};

use super::support::{Handoff, until};

async fn launch(h: &Handoff, from: &str, args: Value) -> String {
    let out = h.call(from, "chat_launch", args).await;
    assert_eq!(out["reportBack"], true);
    let started = out["chatId"].as_str().unwrap().to_owned();
    until(|| h.live().turn_running(&started)).await;
    started
}

/// A started session that waits for one it started itself, which is mid-turn:
/// that one's id and the report it owes.
async fn working_for_a_started_session() -> (Handoff, String, DelegatedTask) {
    let h = Handoff::parent(false, None).await;
    h.live().exit_on_kill.store(true, Ordering::SeqCst);
    let args = json!({"prompt": "Build it", "adapterId": "claude"});
    let middle = launch(&h, &h.parent, args.clone()).await;
    let worker = launch(&h, &middle, args).await;
    h.end_turn(&middle);
    h.until_idle(&middle).await;
    let report = h.store.awaited(&middle).await.unwrap().remove(0);
    (h, worker, report)
}

/// The service's reaction to a chat's end, whichever way it went.
async fn announce_ended(h: &Handoff, chat_id: &str) {
    let chat_id = chat_id.to_owned();
    let event = DaemonEvent::ChatEnded { chat_id };
    h.ctx.chat.orchestration.on_event(&event).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_started_chat_stays_top_level_and_reports_once_over_the_real_queue() {
    let h = Handoff::parent(false, None).await;
    let args = serde_json::json!({"prompt": "Build it", "adapterId": "claude"});
    let out = h.call(&h.parent, "chat_launch", args).await;
    assert_eq!(out["reportBack"], true);
    let started = out["chatId"].as_str().unwrap().to_owned();
    until(|| h.live().has_sink(&started)).await;
    let report = h.store.awaited(&h.parent).await.unwrap().remove(0);
    let chat = h.ctx.chat.chat_manager.get_chat(&started).unwrap();
    assert!(chat.orchestration.delegation.is_none());
    assert_eq!(chat.parent_chat_id.flatten(), None);

    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    let blocker = || h.ctx.chat.chat_manager.move_blocker(&h.parent).unwrap();
    assert_eq!(blocker(), Some("a started session"));
    h.end_turn(&started);
    until(|| h.result_sends(&report.id) == 1).await;
    h.task_until(&report.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    h.announce(&started).await;
    h.announce(&h.parent).await;
    assert_eq!(h.result_sends(&report.id), 1);
    assert!(h.store.awaited(&h.parent).await.unwrap().is_empty());
}

/// The process stops well before the chat reads as closed, so each way runs
/// several times.
#[tokio::test(flavor = "multi_thread")]
async fn a_session_closed_mid_turn_is_never_reported_as_finished() {
    for round in 0..10 {
        for (delete, late_exit) in [(false, false), (false, true), (true, false), (true, true)] {
            let (h, worker, report) = working_for_a_started_session().await;
            h.live().late_exit.store(late_exit, Ordering::SeqCst);
            let chats = &h.ctx.chat.chat_manager;
            if delete {
                assert!(chats.delete_chat(&worker, async {}).await.unwrap());
            } else {
                chats.try_archive_chat(&worker, false).await.unwrap();
            }
            announce_ended(&h, &worker).await;
            let ended = h.task(&report.id).await;
            assert_eq!(
                (ended.status, ended.error.as_deref()),
                (
                    TaskStatus::Interrupted,
                    Some("The session was closed before it finished.")
                ),
                "round {round}, delete: {delete}, late exit: {late_exit}"
            );
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_archive_leaves_a_report_that_still_ends() {
    for process_stopped in [false, true] {
        let (h, worker, report) = working_for_a_started_session().await;
        let chats = &h.ctx.chat.chat_manager;
        if process_stopped {
            let broken = h.ctx.core.db.call(|d| {
                Ok(d.connection().execute_batch(
                    "ALTER TABLE idle_compaction_queue RENAME TO unreadable_queue",
                )?)
            });
            broken.await.unwrap();
            chats.try_archive_chat(&worker, false).await.unwrap();
        } else {
            h.live().refuse_kill.store(true, Ordering::SeqCst);
            chats.try_archive_chat(&worker, false).await.unwrap_err();
            h.announce(&worker).await;
            assert_eq!(h.task(&report.id).await.status, TaskStatus::Running);
            h.end_turn(&worker);
        }
        h.until_idle(&worker).await;
        let chat = chats.get_chat(&worker).unwrap();
        assert_ne!(chat.status, ChatStatus::Archived);
        h.announce(&worker).await;
        let expected = match process_stopped {
            true => TaskStatus::Interrupted,
            false => TaskStatus::Completed,
        };
        assert_eq!(h.task(&report.id).await.status, expected);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn removing_a_started_sessions_project_frees_the_chat_that_waits_for_it() {
    let h = Handoff::parent(false, None).await;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    let made = h.ctx.core.db.call(move |d| d.projects.create(&path, None));
    let other = made.await.unwrap().id;
    let args = json!({"prompt": "Build it", "adapterId": "claude", "projectId": other});
    let started = launch(&h, &h.parent, args).await;
    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    let chats = &h.ctx.chat.chat_manager;
    let blocker = || chats.move_blocker(&h.parent).unwrap();
    assert_eq!(blocker(), Some("a started session"));
    chats.remove_project(&other).await.unwrap();
    announce_ended(&h, &started).await;
    until(|| blocker().is_none()).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_finished_session_an_agent_started_gives_its_process_up_and_takes_a_follow_up() {
    for tool in ["delegate_task", "chat_launch"] {
        let h = Handoff::parent(false, None).await;
        h.live().exit_on_kill.store(true, Ordering::SeqCst);
        let chats = &h.ctx.chat.chat_manager;
        let (child, task) = if tool == "chat_launch" {
            let args = json!({"prompt": "Build it", "adapterId": "claude"});
            let child = launch(&h, &h.parent, args).await;
            (child, h.store.awaited(&h.parent).await.unwrap().remove(0))
        } else {
            let task = h.delegate(&h.parent, "claude").await;
            until(|| h.live().turn_running(&task.child_chat_id)).await;
            (task.child_chat_id.clone(), task)
        };

        // The parent takes no input yet, so the result waits for its turn to end.
        h.live().not_ready.store(true, Ordering::SeqCst);
        h.end_turn(&child);
        h.task_until(&task.id, |t| t.delivery == TaskDelivery::Owed)
            .await;
        h.until_idle(&child).await;
        chats.scan_idle_sessions().await;
        assert!(chats.is_chat_running(&child), "{tool}: not delivered yet");

        // Opened after the turn ends: a running turn that takes input can get the result steered in.
        h.end_turn(&h.parent);
        h.live().not_ready.store(false, Ordering::SeqCst);
        h.task_until(&task.id, |t| t.delivery == TaskDelivery::Delivered)
            .await;
        until(|| h.live().turn_running(&h.parent)).await;
        chats.scan_idle_sessions().await;
        assert!(!chats.is_chat_running(&child), "{tool}: released");
        assert!(chats.is_chat_running(&h.parent), "{tool}: the person's");

        let status = h
            .call(&h.parent, "chat_wait", json!({"chatId": child}))
            .await;
        assert_eq!(status["state"], "idle", "{tool}: {status}");
        let follow_up = json!({"chatId": child, "message": "And the tests?"});
        h.call(&h.parent, "chat_send", follow_up).await;
        until(|| {
            let sent = h.live().sent();
            let mut to_child = sent.iter().filter(|(chat, _)| *chat == child);
            to_child.next_back().unwrap().1.contains("And the tests?")
        })
        .await;
        assert!(chats.is_chat_running(&child), "{tool}: started again");
    }
}
