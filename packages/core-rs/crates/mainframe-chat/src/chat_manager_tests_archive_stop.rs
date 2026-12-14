//! Archiving and discarding a chat whose session will not stop, or tries to start again.
use super::*;
use crate::chat_manager::{ArchiveError, DiscardError};
use crate::test_support::FakeSession;
use mainframe_services::workspace::WorktreeRemoval;
use std::time::Duration;

#[path = "chat_manager_tests_delete.rs"]
mod delete;
#[path = "chat_manager_tests_archive_race.rs"]
mod race;

fn unkillable() -> Arc<FakeSession> {
    let session = FakeSession {
        spawned: true,
        ..Default::default()
    };
    session.fail_kill.store(true, Ordering::SeqCst);
    Arc::new(session)
}

fn seeded(wt: &str, session: Arc<FakeSession>) -> (ChatManager, Arc<FakeDeps>) {
    let chat = worktree_chat("solo", wt);
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let mgr = ChatManager::new(deps.clone());
    seed_active(&mgr, "solo", chat, session);
    (mgr, deps)
}

fn with_side_chat(wt: &str) -> (Chat, Chat) {
    let mut parent = worktree_chat("solo", wt);
    parent.side_chat_id = Some("side".to_string());
    let mut side = worktree_chat("side", wt);
    side.temporary = true;
    side.parent_chat_id = Some(Some("solo".to_string()));
    (parent, side)
}

fn refused_by(result: Result<Option<WorktreeRemoval>, ArchiveError>) -> String {
    match result {
        Err(ArchiveError::SessionWouldNotStop { chat_id, .. }) => chat_id,
        other => panic!("archive was not refused: {other:?}"),
    }
}

fn status(deps: &FakeDeps, chat_id: &str) -> ChatStatus {
    deps.chats_get(chat_id).unwrap().unwrap().status
}

/// A session that will not stop refuses the archive, so a later delete still sees it; a retry archives.
#[tokio::test]
async fn archive_refuses_while_the_session_will_not_stop_and_a_retry_archives() {
    let (_dir, wt) = fake_worktree();
    let session = unkillable();
    let (mgr, deps) = seeded(&wt, session.clone());

    assert_eq!(refused_by(mgr.try_archive_chat("solo", true).await), "solo");

    assert!(removed(&deps).is_empty());
    assert_eq!(status(&deps, "solo"), ChatStatus::Active);
    let users = mgr.worktree_users(&wt).await.unwrap();
    assert_eq!(
        mgr.live_sessions_of(&users),
        ["solo"],
        "a follow-up delete must see the session"
    );

    session.fail_kill.store(false, Ordering::SeqCst);
    let removal = mgr.try_archive_chat("solo", true).await.unwrap();
    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert_eq!(status(&deps, "solo"), ChatStatus::Archived);
}

/// A Codex client whose shutdown timed out reads as not spawned but closing; it still holds the worktree.
#[tokio::test]
async fn a_session_closing_toward_an_unconfirmed_exit_refuses_every_attempt_until_it_exits() {
    let (_dir, wt) = fake_worktree();
    let session = Arc::new(FakeSession::default());
    session.closing.store(true, Ordering::SeqCst);
    session.fail_kill.store(true, Ordering::SeqCst);
    let (mgr, deps) = seeded(&wt, session.clone());
    let users = mgr.worktree_users(&wt).await.unwrap();

    for attempt in ["first", "retry"] {
        let refused = refused_by(mgr.try_archive_chat("solo", true).await);
        assert_eq!(refused, "solo", "{attempt} archive");
        assert_eq!(
            mgr.stop_sessions_of(&users).await,
            ["solo"],
            "{attempt} delete"
        );
        assert_eq!(mgr.live_sessions_of(&users), ["solo"], "{attempt} delete");
    }
    assert!(removed(&deps).is_empty());
    assert_eq!(status(&deps, "solo"), ChatStatus::Active);
    let start = tokio::time::timeout(Duration::from_secs(1), mgr.start_chat("solo"));
    start.await.expect("a refused archive lets starts in again");

    session.closing.store(false, Ordering::SeqCst);
    let removal = mgr.try_archive_chat("solo", true).await.unwrap();
    assert_eq!(removal, Some(WorktreeRemoval::Removed));
}

/// The side chat shares its parent's worktree, so its stuck session refuses the archive too.
#[tokio::test]
async fn a_side_chat_that_will_not_stop_refuses_its_parents_archive() {
    let (_dir, wt) = fake_worktree();
    let (parent, side) = with_side_chat(&wt);
    let deps = FakeDeps::with_chats(vec![parent, side.clone()]);
    let mgr = ChatManager::new(deps.clone());
    seed_active(&mgr, "side", side, unkillable());

    assert_eq!(refused_by(mgr.try_archive_chat("solo", true).await), "side");

    assert!(removed(&deps).is_empty());
    assert!(
        deps.chats_get("side").unwrap().is_some(),
        "the refused archive deleted the side chat's row"
    );
    assert!(mgr.is_chat_running("side"));
    assert_eq!(status(&deps, "solo"), ChatStatus::Active);
}

/// Each session stops its own background tasks before it is stopped.
#[tokio::test]
async fn archive_stops_both_chats_tasks_through_their_live_sessions() {
    let (_dir, wt) = fake_worktree();
    let (parent, side) = with_side_chat(&wt);
    let deps = FakeDeps::with_chats(vec![parent.clone(), side.clone()]);
    let mgr = ChatManager::new(deps.clone());
    seed_active(&mgr, "solo", parent, Arc::new(FakeSession::spawned()));
    seed_active(&mgr, "side", side, Arc::new(FakeSession::spawned()));

    mgr.try_archive_chat("solo", true).await.unwrap();

    let stopped = deps.workspace.tasks_stopped_by_session.lock().unwrap();
    assert_eq!(*stopped, ["side", "solo"]);
}

/// While the parent's session is stopping, the side chat cannot start a session the
/// archive would then discard and leave running in a removed worktree.
#[tokio::test(flavor = "multi_thread")]
async fn a_side_chat_cannot_restart_while_its_parent_stops() {
    let (_dir, wt) = fake_worktree();
    let (parent, side) = with_side_chat(&wt);
    let deps = FakeDeps::with_chats(vec![parent.clone(), side]);
    let mgr = Arc::new(ChatManager::new(deps.clone()));
    let gate = Arc::new(tokio::sync::Semaphore::new(0));
    let stopping = Arc::new(FakeSession {
        spawned: true,
        kill_gate: Some(gate.clone()),
        ..Default::default()
    });
    seed_active(&mgr, "solo", parent, stopping.clone());
    let restarted = Arc::new(FakeSession {
        spawn_ok: true,
        ..Default::default()
    });
    restarted.fail_kill.store(true, Ordering::SeqCst);
    deps.set_session_to_return(restarted.clone());

    let archiver = mgr.clone();
    let archive = tokio::spawn(async move { archiver.try_archive_chat("solo", true).await });
    while stopping.kills() == 0 {
        tokio::task::yield_now().await;
    }
    tokio::time::timeout(Duration::from_secs(1), mgr.start_chat("side"))
        .await
        .expect("the side chat's start fails at once during the archive");
    gate.add_permits(1);
    let removal = archive.await.unwrap().unwrap();

    assert!(
        !restarted.is_spawned(),
        "the side chat started a session during its parent's archive"
    );
    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert!(deps.chats_get("side").unwrap().is_none());
}

/// A delete stops each session first; one that would not stop is named and stays running.
#[tokio::test]
async fn stopping_a_worktrees_sessions_names_one_that_will_not_stop() {
    let (_dir, wt) = fake_worktree();
    let (mgr, _deps) = seeded(&wt, unkillable());
    let users = mgr.worktree_users(&wt).await.unwrap();

    assert_eq!(mgr.stop_sessions_of(&users).await, ["solo"]);
    assert_eq!(mgr.live_sessions_of(&users), ["solo"]);
}

/// A discard whose session will not stop keeps the chat's row and live state.
#[tokio::test]
async fn discarding_a_chat_whose_session_will_not_stop_keeps_it() {
    let mut chat = test_chat("draft");
    chat.temporary = true;
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let mgr = ChatManager::new(deps.clone());
    seed_active(&mgr, "draft", chat, unkillable());

    let refused = mgr.discard_chat("draft").await;

    assert!(matches!(refused, Err(DiscardError::SessionWouldNotStop(_))));
    assert_eq!(refused.unwrap_err().status_kind(), StatusKind::Conflict);
    assert!(deps.chats_get("draft").unwrap().is_some());
    assert!(mgr.is_chat_running("draft"));
}

/// Every session stops before anything is torn down, so one that will not
/// stop keeps the project, every chat's row and the chats stopped before it.
#[tokio::test]
async fn removing_a_project_whose_session_will_not_stop_keeps_it_and_its_chats() {
    let mut first = test_chat("first");
    first.project_id = "p1".to_string();
    let mut stuck = test_chat("stuck");
    stuck.project_id = "p1".to_string();
    let deps = FakeDeps::with_chats(vec![first.clone(), stuck.clone()]);
    let mgr = ChatManager::new(deps.clone());
    seed_active(&mgr, "first", first, Arc::new(FakeSession::spawned()));
    seed_active(&mgr, "stuck", stuck, unkillable());

    let refused = mgr.remove_project("p1").await.unwrap_err();

    assert_eq!(refused.status_kind(), StatusKind::Conflict);
    assert!(
        matches!(&refused, RemoveProjectError::SessionWouldNotStop { chat_id, .. } if chat_id == "stuck")
    );
    assert!(deps.paths.project_removed.lock().unwrap().is_empty());
    for chat_id in ["first", "stuck"] {
        assert!(
            deps.chats_get(chat_id).unwrap().is_some(),
            "{chat_id}'s row"
        );
        assert!(
            mgr.shared.active_chats.contains_key(chat_id),
            "{chat_id}'s live state was dropped"
        );
    }
    assert!(mgr.is_chat_running("stuck"));
    assert!(
        !deps
            .events()
            .iter()
            .any(|event| matches!(event, DaemonEvent::ChatEnded { .. }))
    );
}

/// A chat stopped early in a project removal cannot start again while a later
/// chat stops: the removal would forget the new session and leave it running.
#[tokio::test(flavor = "multi_thread")]
async fn a_chat_cannot_restart_while_its_project_is_removed() {
    let (_dir, wt) = fake_worktree();
    let mut first = worktree_chat("first", &wt);
    first.project_id = "p1".to_string();
    let mut stopping = worktree_chat("stopping", &wt);
    stopping.project_id = "p1".to_string();
    let deps = FakeDeps::with_chats(vec![first.clone(), stopping.clone()]);
    let mgr = Arc::new(ChatManager::new(deps.clone()));
    let gate = Arc::new(tokio::sync::Semaphore::new(0));
    let gated = Arc::new(FakeSession {
        spawned: true,
        kill_gate: Some(gate.clone()),
        ..Default::default()
    });
    // Already stopped, as the removal's first loop leaves it.
    seed_active(&mgr, "first", first, Arc::new(FakeSession::default()));
    seed_active(&mgr, "stopping", stopping, gated.clone());
    let restarted = Arc::new(FakeSession {
        spawn_ok: true,
        ..Default::default()
    });
    deps.set_session_to_return(restarted.clone());

    let remover = mgr.clone();
    let removal = tokio::spawn(async move { remover.remove_project("p1").await });
    while gated.kills() == 0 {
        tokio::task::yield_now().await;
    }
    tokio::time::timeout(Duration::from_secs(1), mgr.start_chat("first"))
        .await
        .expect("the start fails at once during the removal");
    gate.add_permits(1);
    removal.await.unwrap().unwrap();

    assert!(
        !restarted.is_spawned(),
        "a session started during the project removal and was left running"
    );
    assert_eq!(*deps.paths.project_removed.lock().unwrap(), ["p1"]);
    assert!(
        !deps
            .events()
            .iter()
            .any(|event| matches!(event, DaemonEvent::Error { .. })),
        "the refused start was reported as a daemon error"
    );
}
