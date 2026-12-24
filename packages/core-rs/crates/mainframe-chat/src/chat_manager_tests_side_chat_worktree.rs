//! A side chat follows its parent when the parent changes worktree.
use super::*;
use crate::test_support::FakeSession;
use mainframe_types::sync::LockExt as _;

/// `c1` and its open side chat, whose process runs. Returns the side chat's id.
async fn open_pair(working: bool) -> (Arc<FakeDeps>, ChatManager, String, Arc<FakeSession>) {
    let deps = FakeDeps::with_chats(vec![parent_chat("c1")]);
    let mgr = ChatManager::new(deps.clone());
    let mut side = mgr.open_side_chat("c1").await.expect("open should succeed");
    side.vendor_session_id = Some("side-session".to_string());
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
    let transcripts = deps.workspace.moved_sessions.lock_recover().clone();
    assert_eq!(transcripts, ["side-session"]);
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

#[tokio::test]
async fn an_open_request_blocks_the_move_until_it_is_answered() {
    let (_dir, wt) = fake_worktree();
    let (_deps, mgr, side, session) = open_pair(false).await;

    for waiting in ["c1", side.as_str()] {
        let permissions = &mgr.shared.permissions;
        permissions.lock_recover().enqueue(waiting, card());

        let refused = mgr.attach_worktree("c1", &wt, None).await.unwrap_err();

        assert!(matches!(refused, ConfigError::ChatBusy), "{waiting}");
        assert_eq!(session.kills(), 0, "{waiting}");
        assert!(permissions.lock_recover().has_pending(waiting));
        permissions.lock_recover().clear(waiting);
    }
    mgr.attach_worktree("c1", &wt, None).await.unwrap();
}

fn card() -> mainframe_types::adapter::ControlRequest {
    mainframe_types::adapter::ControlRequest {
        request_id: "plan".to_string(),
        tool_name: "ExitPlanMode".to_string(),
        tool_use_id: "plan".to_string(),
        input: std::collections::HashMap::new(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

#[tokio::test]
async fn a_message_to_a_side_chat_waits_for_its_parents_move() {
    let (_dir, wt) = fake_worktree();
    let (deps, mgr, side, _session) = open_pair(false).await;
    let mut parent = parent_chat("c1");
    parent.vendor_session_id = Some("parent-session".to_string());
    parent.side_chat_id = Some(side.clone());
    let gate = Arc::new(tokio::sync::Semaphore::new(0));
    let stopping = Arc::new(FakeSession {
        spawned: true,
        kill_gate: Some(gate.clone()),
        ..Default::default()
    });
    seed_active(&mgr, "c1", parent, stopping.clone());
    deps.set_session_to_return(Arc::new(FakeSession {
        spawn_ok: true,
        ..Default::default()
    }));
    let mgr = Arc::new(mgr);

    let (mover, target) = (mgr.clone(), wt.clone());
    let moving = tokio::spawn(async move { mover.attach_worktree("c1", &target, None).await });
    while stopping.kills() == 0 {
        tokio::task::yield_now().await;
    }
    let (sender, to) = (mgr.clone(), side.clone());
    let sending = tokio::spawn(async move { sender.send_message(&to, "hi", None, None).await });
    for _ in 0..100 {
        tokio::task::yield_now().await;
    }
    assert!(!sending.is_finished(), "it would be cut off by the move");

    gate.add_permits(1);
    moving.await.unwrap().unwrap();
    sending.await.unwrap().unwrap();
    let sessions = deps.created_sessions();
    let started: Vec<_> = sessions
        .iter()
        .filter(|options| options.mainframe_chat_id == side)
        .map(|options| options.project_path.as_str())
        .collect();
    assert_eq!(started, [wt.as_str()]);
}
