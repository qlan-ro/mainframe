//! Archiving with `delete_worktree` while another live chat shares the worktree.
use super::*;
use mainframe_services::workspace::WorktreeRemoval;

fn worktree_chat(id: &str, wt: &str) -> Chat {
    std::fs::create_dir_all("/tmp/test").expect("create the fake project dir");
    let mut c = test_chat(id);
    c.status = ChatStatus::Active;
    c.worktree_path = Some(wt.to_string());
    c.branch_name = Some("feat/shared".to_string());
    c.base_branch = Some("main".to_string());
    c
}

fn fake_worktree() -> (tempfile::TempDir, String) {
    let dir = tempfile::TempDir::new().unwrap();
    std::fs::create_dir(dir.path().join(".git")).unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    (dir, path)
}

#[tokio::test]
async fn archiving_a_fork_with_delete_keeps_a_worktree_its_parent_still_uses() {
    let (_dir, wt) = fake_worktree();
    let parent = worktree_chat("parent", &wt);
    let mut fork = worktree_chat("fork", &wt);
    fork.parent_chat_id = Some(Some("parent".to_string()));
    let deps = FakeDeps::with_chats(vec![parent, fork]);
    let mgr = ChatManager::new(deps.clone());

    mgr.archive_chat("fork", true).await;

    let removed = deps.workspace.removed_worktrees.lock().unwrap().clone();
    assert!(
        removed.is_empty(),
        "removed a worktree the active parent chat is still bound to: {removed:?}"
    );
}

#[tokio::test]
async fn archiving_the_only_chat_on_a_worktree_with_delete_removes_it() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("solo", &wt)]);
    let mgr = ChatManager::new(deps.clone());

    mgr.archive_chat("solo", true).await;

    let removed = deps.workspace.removed_worktrees.lock().unwrap().clone();
    assert_eq!(removed.len(), 1, "{removed:?}");
    assert_eq!(removed[0].1, wt);
    assert_eq!(removed[0].2, "feat/shared");
}

fn removed(deps: &FakeDeps) -> Vec<(String, String, String)> {
    deps.workspace.removed_worktrees.lock().unwrap().clone()
}

fn kills(deps: &FakeDeps) -> Vec<String> {
    let order = deps.workspace.order.lock().unwrap();
    order
        .iter()
        .filter(|e| e.starts_with("kill:"))
        .cloned()
        .collect()
}

async fn archive_beside(other: Chat, wt: &str) -> (Option<WorktreeRemoval>, Arc<FakeDeps>) {
    let deps = FakeDeps::with_chats(vec![worktree_chat("leaving", wt), other]);
    let mgr = ChatManager::new(deps.clone());
    (mgr.archive_chat("leaving", true).await, deps)
}

#[tokio::test]
async fn a_worktree_shared_with_an_open_chat_is_kept_and_its_tasks_are_not_swept() {
    let (_dir, wt) = fake_worktree();

    let (removal, deps) = archive_beside(worktree_chat("child", &wt), &wt).await;

    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(removed(&deps).is_empty());
    assert_eq!(kills(&deps), ["kill:leaving:no-wt"]);
}

#[tokio::test]
async fn an_ended_chat_or_one_in_another_project_still_holds_the_worktree() {
    let (_dir, wt) = fake_worktree();
    let mut ended = worktree_chat("ended", &wt);
    ended.status = ChatStatus::Ended;
    let mut elsewhere = worktree_chat("elsewhere", &wt);
    elsewhere.project_id = "p2".to_string();

    for other in [ended, elsewhere] {
        let (removal, deps) = archive_beside(other, &wt).await;
        assert_eq!(removal, Some(WorktreeRemoval::InUse));
        assert!(removed(&deps).is_empty());
    }
}

#[tokio::test]
async fn a_chat_bound_through_another_spelling_of_the_path_still_holds_the_worktree() {
    let (dir, wt) = fake_worktree();
    let alias = format!("{}-alias", dir.path().display());
    std::os::unix::fs::symlink(dir.path(), &alias).unwrap();

    let (removal, deps) = archive_beside(worktree_chat("aliased", &alias), &wt).await;
    std::fs::remove_file(&alias).unwrap();

    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(removed(&deps).is_empty());
}

#[tokio::test]
async fn an_archived_chat_does_not_hold_the_worktree() {
    let (_dir, wt) = fake_worktree();
    let mut archived = worktree_chat("archived", &wt);
    archived.status = ChatStatus::Archived;

    let (removal, deps) = archive_beside(archived, &wt).await;

    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert_eq!(removed(&deps).len(), 1);
    assert_eq!(kills(&deps), [format!("kill:leaving:{wt}")]);
}

/// The sharing check runs again after teardown, so a chat that attached meanwhile keeps the worktree.
#[tokio::test]
async fn a_chat_that_attaches_during_teardown_keeps_the_worktree() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("leaving", &wt)]);
    *deps.workspace.opened_during_kill.lock().unwrap() = Some(worktree_chat("late", &wt));
    let mgr = ChatManager::new(deps.clone());

    let removal = mgr.archive_chat("leaving", true).await;

    assert_eq!(removal, Some(WorktreeRemoval::InUse));
    assert!(removed(&deps).is_empty());
}

#[tokio::test]
async fn archiving_without_delete_touches_no_worktree() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("solo", &wt)]);
    let mgr = ChatManager::new(deps.clone());

    assert_eq!(mgr.archive_chat("solo", false).await, None);

    assert!(removed(&deps).is_empty());
    assert_eq!(kills(&deps), ["kill:solo:no-wt"]);
}

#[tokio::test]
async fn disabling_a_draft_chats_worktree_keeps_one_another_chat_uses() {
    let (_dir, wt) = fake_worktree();
    let deps = FakeDeps::with_chats(vec![worktree_chat("other", &wt)]);
    let mgr = ChatManager::new(deps.clone());
    let draft = mgr
        .create_chat(NewChat {
            project_id: "p1".into(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    mgr.attach_worktree(&draft.id, &wt, Some("feat/shared"))
        .await
        .unwrap();

    mgr.disable_worktree(&draft.id).await.unwrap();

    assert_eq!(mgr.get_chat(&draft.id).unwrap().worktree_path, None);
    assert!(removed(&deps).is_empty());
}

fn unkillable() -> Arc<crate::test_support::FakeSession> {
    let session = crate::test_support::FakeSession {
        spawned: true,
        ..Default::default()
    };
    session.fail_kill.store(true, Ordering::SeqCst);
    Arc::new(session)
}

fn seeded_unkillable(
    wt: &str,
) -> (
    ChatManager,
    Arc<FakeDeps>,
    Arc<crate::test_support::FakeSession>,
) {
    let chat = worktree_chat("solo", wt);
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let mgr = ChatManager::new(deps.clone());
    let session = unkillable();
    seed_active(&mgr, "solo", chat, session.clone());
    (mgr, deps, session)
}

fn refused_by(
    result: Result<Option<WorktreeRemoval>, crate::chat_manager::ArchiveError>,
) -> String {
    match result {
        Err(crate::chat_manager::ArchiveError::SessionWouldNotStop { chat_id, .. }) => chat_id,
        other => panic!("archive was not refused: {other:?}"),
    }
}

/// A session that will not stop refuses the archive, so a later delete still sees it; a retry archives.
#[tokio::test]
async fn archive_refuses_while_the_session_will_not_stop_and_a_retry_archives() {
    let (_dir, wt) = fake_worktree();
    let (mgr, deps, session) = seeded_unkillable(&wt);

    assert_eq!(refused_by(mgr.try_archive_chat("solo", true).await), "solo");

    assert!(removed(&deps).is_empty());
    assert_eq!(
        deps.chats_get("solo").unwrap().unwrap().status,
        ChatStatus::Active
    );
    let users = mgr.worktree_users(&wt).await.unwrap();
    assert_eq!(
        mgr.live_sessions_of(&users),
        ["solo"],
        "a follow-up delete must see the session"
    );

    session.fail_kill.store(false, Ordering::SeqCst);
    let removal = mgr.try_archive_chat("solo", true).await.unwrap();
    assert_eq!(removal, Some(WorktreeRemoval::Removed));
    assert_eq!(
        deps.chats_get("solo").unwrap().unwrap().status,
        ChatStatus::Archived
    );
}

/// The side chat shares its parent's worktree, so its stuck session refuses the archive too.
#[tokio::test]
async fn a_side_chat_that_will_not_stop_refuses_its_parents_archive() {
    let (_dir, wt) = fake_worktree();
    let mut parent = worktree_chat("solo", &wt);
    parent.side_chat_id = Some("side".to_string());
    let mut side = worktree_chat("side", &wt);
    side.temporary = true;
    side.parent_chat_id = Some(Some("solo".to_string()));
    let deps = FakeDeps::with_chats(vec![parent.clone(), side.clone()]);
    let mgr = ChatManager::new(deps.clone());
    seed_active(&mgr, "side", side, unkillable());

    assert_eq!(refused_by(mgr.try_archive_chat("solo", true).await), "side");

    assert!(removed(&deps).is_empty());
    assert!(
        deps.chats_get("side").unwrap().is_some(),
        "the side chat was discarded"
    );
    assert!(mgr.is_chat_running("side"));
    assert_eq!(
        deps.chats_get("solo").unwrap().unwrap().status,
        ChatStatus::Active
    );
}

/// A delete stops each session first; one that would not stop is named and stays running.
#[tokio::test]
async fn stopping_a_worktrees_sessions_names_one_that_will_not_stop() {
    let (_dir, wt) = fake_worktree();
    let (mgr, _deps, _session) = seeded_unkillable(&wt);
    let users = mgr.worktree_users(&wt).await.unwrap();

    assert_eq!(mgr.stop_sessions_of(&users).await, ["solo"]);
    assert_eq!(mgr.live_sessions_of(&users), ["solo"]);
}
