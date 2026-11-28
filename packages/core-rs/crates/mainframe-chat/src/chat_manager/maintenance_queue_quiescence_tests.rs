use super::*;
use crate::chat_manager::{
    idle_compaction_tests::fixture, idle_test_session::IdleTestSession,
    maintenance_queue::wait_tests::finish_turn,
};
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::sync::LockExt as _;
use std::time::Duration;

fn claude() -> IdleTestSession {
    IdleTestSession::new()
}

fn codex() -> IdleTestSession {
    let mut session = IdleTestSession::new();
    session.inner.adapter = Some("codex".into());
    session
}

fn set(session: &IdleTestSession, state: InputQuiescence) {
    *session.quiescence.lock_recover() = state;
}

fn wake(session: &IdleTestSession) {
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    sink.on_quiescent();
}

fn sent(session: &IdleTestSession) -> Vec<String> {
    session
        .sent
        .lock_recover()
        .iter()
        .map(|(text, _)| text.clone())
        .collect()
}

async fn wait_until_sent(session: &IdleTestSession, count: usize) {
    tokio::time::timeout(Duration::from_secs(2), async {
        while session.sent.lock_recover().len() < count {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("queued prompt was not delivered");
}

#[tokio::test(flavor = "multi_thread")]
async fn claude_holds_queued_prompt_until_background_work_and_follow_up_settle() {
    holds_queued_prompt_until_quiescent(claude()).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn codex_holds_queued_prompt_until_child_work_settles() {
    holds_queued_prompt_until_quiescent(codex()).await;
}

async fn holds_queued_prompt_until_quiescent(test_session: IdleTestSession) {
    let (manager, deps, session) = fixture(test_session).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager
        .send_message_with_queue_id("c", "queued", None, None)
        .await
        .unwrap()
        .expect("a prompt sent during a turn is queued");

    // The turn ends while background work is still running.
    set(&session, InputQuiescence::Busy);
    finish_turn(&session, false);
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["first"]);
    let queued = deps.idle_queue_list("c").unwrap();
    assert_eq!(queued.len(), 1);
    assert_eq!(queued[0].delivery, DeliveryState::Pending);

    // The work settled, but a follow-up turn may still start.
    set(
        &session,
        InputQuiescence::Settling(Duration::from_millis(20)),
    );
    let mut drain = {
        let manager = manager.clone();
        tokio::spawn(async move { manager.drain_scheduled_queue("c").await })
    };
    assert!(
        tokio::time::timeout(Duration::from_millis(100), &mut drain)
            .await
            .is_err(),
        "the drain keeps rechecking while the provider settles"
    );
    assert_eq!(sent(&session), ["first"]);

    set(&session, InputQuiescence::Quiet);
    tokio::time::timeout(Duration::from_secs(2), drain)
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert_eq!(sent(&session), ["first", "queued"]);
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn claude_queued_prompt_goes_out_promptly_after_a_plain_turn_end() {
    goes_out_promptly_after_plain_turn_end(claude()).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn codex_queued_prompt_goes_out_promptly_after_a_plain_turn_end() {
    goes_out_promptly_after_plain_turn_end(codex()).await;
}

async fn goes_out_promptly_after_plain_turn_end(test_session: IdleTestSession) {
    let (manager, _deps, session) = fixture(test_session).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager
        .send_message_with_queue_id("c", "queued", None, None)
        .await
        .unwrap()
        .unwrap();
    let ended = std::time::Instant::now();
    finish_turn(&session, false);
    wait_until_sent(&session, 2).await;
    assert!(ended.elapsed() < Duration::from_millis(500));
    assert_eq!(sent(&session), ["first", "queued"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn send_to_a_chat_that_only_looks_idle_waits_for_quiescence() {
    let (manager, _deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    set(&session, InputQuiescence::Busy);
    let queued = manager
        .send_message_with_queue_id("c", "from the outbox", None, None)
        .await
        .unwrap();
    assert!(queued.is_some(), "an autonomous turn must not receive it");
    manager.drain_scheduled_queue("c").await.unwrap();
    assert!(sent(&session).is_empty());

    set(&session, InputQuiescence::Quiet);
    wake(&session);
    wait_until_sent(&session, 1).await;
    assert_eq!(sent(&session), ["from the outbox"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn steer_still_reaches_the_running_turn_during_background_work() {
    let (manager, _deps, session) = fixture(codex()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    set(&session, InputQuiescence::Busy);
    manager.steer_message("c", "steer now").await.unwrap();
    assert_eq!(*session.steered.lock_recover(), ["steer now"]);
    assert_eq!(sent(&session), ["first"]);
}
