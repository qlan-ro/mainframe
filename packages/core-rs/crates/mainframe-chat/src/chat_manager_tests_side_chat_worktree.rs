//! A side chat follows its parent when the parent changes worktree.
use super::*;
use crate::test_support::FakeSession;

/// `c1` and its open side chat, whose process runs. Returns the side chat's id.
async fn open_pair(working: bool) -> (Arc<FakeDeps>, ChatManager, String, Arc<FakeSession>) {
    let deps = FakeDeps::with_chats(vec![parent_chat("c1")]);
    let mgr = ChatManager::new(deps.clone());
    let mut side = mgr.open_side_chat("c1").await.expect("open should succeed");
    if working {
        side.process_state = Some(Some(ProcessState::Working));
    }
    let (id, session) = (side.id.clone(), Arc::new(FakeSession::spawned()));
    seed_active(&mgr, &id, side, session.clone());
    (deps, mgr, id, session)
}

#[tokio::test]
async fn a_side_chat_follows_its_parent_into_a_worktree_and_back() {
    let (_dir, wt) = fake_worktree();
    let (deps, mgr, side, session) = open_pair(false).await;

    mgr.attach_worktree("c1", &wt, Some("feat/x"))
        .await
        .unwrap();

    let moved = mgr.get_chat(&side).unwrap();
    assert_eq!(moved.worktree_path.as_deref(), Some(wt.as_str()));
    assert_eq!(moved.branch_name.as_deref(), Some("feat/x"));
    assert_eq!(session.kills(), 1, "its process ran in the old directory");
    mgr.start_chat(&side).await;
    let sessions = deps.created_sessions();
    let started = sessions
        .iter()
        .rfind(|options| options.mainframe_chat_id == side)
        .unwrap();
    assert_eq!(started.project_path, wt);

    mgr.continue_in_project_root("c1").await.unwrap();
    assert_eq!(mgr.get_chat(&side).unwrap().worktree_path, None);
}

#[tokio::test]
async fn a_working_side_chat_blocks_its_parents_move() {
    let (_dir, wt) = fake_worktree();
    let (_deps, mgr, side, session) = open_pair(true).await;

    let refused = mgr.attach_worktree("c1", &wt, None).await.unwrap_err();

    assert!(matches!(refused, ConfigError::ChatBusy));
    assert_eq!(session.kills(), 0);
    for id in ["c1", side.as_str()] {
        assert_eq!(mgr.get_chat(id).unwrap().worktree_path, None, "{id}");
    }
}
