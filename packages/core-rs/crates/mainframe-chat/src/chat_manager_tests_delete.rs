//! `delete_chat`: a soft delete that stops the chat like an archive, keeps
//! its worktree, and changes nothing when the stop fails.

use super::*;
use crate::chat_manager::DeleteError;
use std::sync::atomic::AtomicBool;

fn torn_down(flag: &Arc<AtomicBool>) -> impl std::future::Future<Output = ()> {
    let flag = flag.clone();
    async move { flag.store(true, Ordering::SeqCst) }
}

fn ended(deps: &FakeDeps, chat_id: &str) -> bool {
    deps.events()
        .iter()
        .any(|event| matches!(event, DaemonEvent::ChatEnded { chat_id: id } if id == chat_id))
}

#[tokio::test]
async fn a_delete_whose_session_will_not_stop_keeps_the_chat_and_a_retry_deletes_it() {
    let (_dir, wt) = fake_worktree();
    let session = unkillable();
    let (mgr, deps) = seeded(&wt, session.clone());
    let teardown = Arc::new(AtomicBool::new(false));

    let refused = mgr.delete_chat("solo", torn_down(&teardown)).await;

    assert!(matches!(
        refused,
        Err(DeleteError::SessionWouldNotStop { ref chat_id, .. }) if chat_id == "solo"
    ));
    assert!(!teardown.load(Ordering::SeqCst), "nothing was torn down");
    assert!(deps.chats_get("solo").unwrap().is_some());
    assert!(mgr.is_chat_running("solo"));
    assert!(!ended(&deps, "solo"));

    session.fail_kill.store(false, Ordering::SeqCst);
    assert!(mgr.delete_chat("solo", torn_down(&teardown)).await.unwrap());

    assert!(teardown.load(Ordering::SeqCst));
    assert!(deps.chats_get("solo").unwrap().is_none());
    assert!(!mgr.is_chat_running("solo"));
    assert!(ended(&deps, "solo"));
    assert!(removed(&deps).is_empty(), "the worktree stays");
}

#[tokio::test]
async fn deleting_again_or_deleting_an_unknown_chat_reports_nothing_deleted() {
    let (_dir, wt) = fake_worktree();
    let (mgr, _deps) = seeded(&wt, Arc::new(FakeSession::spawned()));
    let teardown = Arc::new(AtomicBool::new(false));

    assert!(mgr.delete_chat("solo", torn_down(&teardown)).await.unwrap());
    assert!(!mgr.delete_chat("solo", torn_down(&teardown)).await.unwrap());
    assert!(
        !mgr.delete_chat("missing", torn_down(&teardown))
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn a_side_chat_goes_with_its_parent_and_never_on_its_own() {
    let (_dir, wt) = fake_worktree();
    let (parent, side) = with_side_chat(&wt);
    let deps = FakeDeps::with_chats(vec![parent, side]);
    let mgr = ChatManager::new(deps.clone());
    let teardown = Arc::new(AtomicBool::new(false));

    let refused = mgr.delete_chat("side", torn_down(&teardown)).await;
    assert!(matches!(refused, Err(DeleteError::SideChat)));
    assert!(deps.chats_get("side").unwrap().is_some());

    assert!(mgr.delete_chat("solo", torn_down(&teardown)).await.unwrap());
    assert!(deps.chats_get("side").unwrap().is_none());
    assert!(removed(&deps).is_empty(), "the shared worktree stays");
}
