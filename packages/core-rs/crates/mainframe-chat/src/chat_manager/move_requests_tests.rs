use super::super::idle_compaction_tests::fixture;
use super::super::maintenance_queue_payload::tests::task;
use super::super::maintenance_queue_quiescence::tests::{claude, sent};
use super::*;
use crate::test_support::FakeDeps;
use mainframe_db::session_move_requests::{accept, find, propose};
use mainframe_types::session_move::{MoveRequestStatus, NewMoveRequest};
use mainframe_types::sync::LockExt as _;

fn suggest(deps: &FakeDeps) -> String {
    let request = NewMoveRequest {
        target: None,
        reason: "The laptop is closing.".into(),
        next_step: None,
    };
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(move |d| propose(d.connection(), "c", &request))
        .unwrap()
        .id
}

fn accepted(deps: &FakeDeps, id: &str) -> bool {
    let (db, id) = (deps.store.idle_db.get().unwrap(), id.to_owned());
    db.call_blocking(move |d| accept(d.connection(), "c", &id, "m1"))
        .unwrap()
}

fn status(deps: &FakeDeps, id: &str) -> MoveRequestStatus {
    let (db, id) = (deps.store.idle_db.get().unwrap(), id.to_owned());
    db.call_blocking(move |d| find(d.connection(), "c", &id))
        .unwrap()
        .unwrap()
        .status
}

fn announced(deps: &FakeDeps) -> bool {
    let is_update = |event: &DaemonEvent| matches!(event, DaemonEvent::ChatUpdated { .. });
    deps.events().iter().any(is_update)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_withdraws_the_waiting_request() {
    let (manager, deps, session) = fixture(claude()).await;
    let id = suggest(&deps);
    deps.clear_events();
    manager.send_message("c", "wait", None, None).await.unwrap();
    assert_eq!(status(&deps, &id), MoveRequestStatus::Withdrawn);
    assert!(announced(&deps));
    assert_eq!(sent(&session), ["wait"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_steer_and_a_task_result_withdraw_it_too() {
    let mut fake = claude();
    fake.can_steer = true;
    let (manager, deps, _session) = fixture(fake).await;
    let id = suggest(&deps);
    let cell = manager.shared.active("c").unwrap();
    cell.lock_recover().chat.process_state = Some(Some(ProcessState::Working));
    manager.steer_message("c", "not yet").await.unwrap();
    assert_eq!(status(&deps, &id), MoveRequestStatus::Withdrawn);

    let id = suggest(&deps);
    let owed = task();
    let result = manager.enqueue_task_result("c", "done", "Review", &owed);
    result.await.unwrap();
    assert_eq!(status(&deps, &id), MoveRequestStatus::Withdrawn);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_racing_an_accept_waits_for_it_and_only_one_decides() {
    for accept_first in [true, false] {
        let (manager, deps, session) = fixture(claude()).await;
        let id = suggest(&deps);
        let guard = manager.lock_idle_for_move("c").await.unwrap();
        let mut send = std::pin::pin!(manager.send_message("c", "late", None, None));
        std::future::poll_fn(|cx| {
            assert!(send.as_mut().poll(cx).is_pending());
            std::task::Poll::Ready(())
        })
        .await;
        assert_eq!(status(&deps, &id), MoveRequestStatus::Pending);
        if accept_first {
            assert!(accepted(&deps, &id));
        }
        drop(guard);
        send.await.unwrap();
        assert_eq!(accepted(&deps, &id), accept_first);
        let expected = if accept_first {
            MoveRequestStatus::Accepted
        } else {
            MoveRequestStatus::Withdrawn
        };
        assert_eq!(status(&deps, &id), expected);
        assert_eq!(sent(&session), ["late"]);
    }
}
