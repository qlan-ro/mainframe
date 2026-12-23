//! A setting changed while a sent message is still starting the session.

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
