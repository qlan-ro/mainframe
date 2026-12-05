use mainframe_types::sync::LockExt as _;

use super::idle_compaction_tests::{compactor, fixture};
use super::idle_test_session::IdleTestSession;
use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

#[tokio::test]
async fn rejected_dispatch_removes_registered_request() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let mut compactor = compactor(&manager);
    let cell = manager.shared.active("c").unwrap();
    let checks = AtomicUsize::new(0);
    compactor.now = Arc::new(move || {
        if checks.fetch_add(1, Ordering::Relaxed) == 1 {
            cell.lock_recover().chat.process_state = Some(Some(ProcessState::Working));
        }
        now_ms()
    });

    compactor.evaluate("c").await;

    assert!(deps.idle_run_get("c").unwrap().unwrap().claim.is_some());
    assert!(session.requests.lock_recover().is_empty());
    assert!(
        manager
            .shared
            .maintenance
            .requests
            .lock_recover()
            .is_empty()
    );
}
