//! A setting or worktree changed while the session is still starting.

use std::sync::atomic::Ordering;

use super::*;

#[tokio::test]
async fn a_mode_change_during_a_start_keeps_the_session_that_takes_the_message() {
    for (permission_mode, plan_mode) in
        [(Some(ExecutionMode::AcceptEdits), None), (None, Some(true))]
    {
        // A session is stored before its process runs.
        let session = Arc::new(FakeSession {
            set_permission_mode_ok: true,
            set_plan_mode_ok: true,
            ..FakeSession::default()
        });
        let cell = cell_with(session.clone());
        let manager = Harness::new(Setup::new(cell.clone()));
        let start = manager.lifecycle.claim_start("c1").await;
        let mut change = std::pin::pin!(manager.update_chat_config(
            "c1",
            None,
            None,
            permission_mode,
            plan_mode
        ));
        std::future::poll_fn(|cx| {
            assert!(change.as_mut().poll(cx).is_pending());
            std::task::Poll::Ready(())
        })
        .await;
        session.spawned_after_spawn.store(true, Ordering::SeqCst);
        drop(start);
        change.await.unwrap();

        assert_eq!(session.kills(), 0);
        assert_eq!(manager.starts(), 0);
        let chat = cell.lock().unwrap().chat.clone();
        assert!(permission_mode.is_none() || chat.permission_mode == permission_mode);
        assert!(plan_mode.is_none() || chat.plan_mode == plan_mode);
    }
}

#[tokio::test]
async fn attaching_a_worktree_during_a_start_stops_that_session_before_the_new_one() {
    let session = Arc::new(FakeSession::default());
    let cell = cell_with_chat(worktreed_chat(), session.clone());
    let manager = Harness::new(Setup::with_project(cell, test_project()));
    let start = manager.lifecycle.claim_start("c1").await;
    let mut attach = std::pin::pin!(manager.attach_worktree("c1", "/new/wt", Some("feat")));
    std::future::poll_fn(|cx| {
        assert!(attach.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    session.spawned_after_spawn.store(true, Ordering::SeqCst);
    drop(start);
    attach.await.unwrap();

    assert_eq!(session.kills(), 1);
    let sessions = manager.deps.created_sessions();
    let started: Vec<_> = sessions.iter().map(|s| s.project_path.as_str()).collect();
    assert_eq!(started, ["/new/wt"]);
}
