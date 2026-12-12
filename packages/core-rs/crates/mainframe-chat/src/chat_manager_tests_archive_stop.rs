//! Archiving and discarding a chat whose session will not stop, or tries to start again.
use super::*;
use crate::chat_manager::{ArchiveError, DiscardError};
use crate::test_support::FakeSession;
use mainframe_services::workspace::WorktreeRemoval;
use std::time::Duration;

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
    let starter = mgr.clone();
    let mut start = tokio::spawn(async move { starter.start_chat("side").await });
    let waited = tokio::time::timeout(Duration::from_millis(50), &mut start).await;
    assert!(
        waited.is_err(),
        "the side chat's start waits for the archive"
    );
    gate.add_permits(1);
    let removal = archive.await.unwrap().unwrap();
    tokio::time::timeout(Duration::from_secs(1), start)
        .await
        .expect("the start ends once the archive does")
        .unwrap();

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
