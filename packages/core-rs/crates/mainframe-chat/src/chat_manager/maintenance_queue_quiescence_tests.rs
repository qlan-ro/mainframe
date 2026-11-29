use super::*;
use crate::chat_manager::{
    idle_compaction_tests::fixture,
    idle_test_session::{IdleTestSession, write_through},
    maintenance_queue::wait_tests::finish_turn,
};
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::sync::LockExt as _;
use std::time::Duration;

pub(in crate::chat_manager) fn claude() -> IdleTestSession {
    IdleTestSession::new()
}

pub(in crate::chat_manager) fn codex() -> IdleTestSession {
    let mut session = IdleTestSession::new();
    session.inner.adapter = Some("codex".into());
    session
}

pub(in crate::chat_manager) fn set(session: &IdleTestSession, state: InputQuiescence) {
    *session.quiescence.lock_recover() = state;
}

pub(in crate::chat_manager) fn wake(session: &IdleTestSession) {
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    sink.on_quiescent();
}

pub(in crate::chat_manager) fn sent(session: &IdleTestSession) -> Vec<String> {
    session
        .sent
        .lock_recover()
        .iter()
        .map(|(text, _)| text.clone())
        .collect()
}

pub(in crate::chat_manager) async fn wait_until_sent(session: &IdleTestSession, count: usize) {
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

pub(in crate::chat_manager) async fn take_guard(
    session: &IdleTestSession,
) -> mainframe_adapter_api::adapter::QueuedWriteCheck {
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            if let Some(guard) = session.write_guard.lock_recover().take() {
                return guard;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("queued prompt was not dispatched")
}

#[tokio::test(flavor = "multi_thread")]
async fn a_turn_reported_before_the_final_check_returns_the_prompt_unwritten() {
    let mut fake = claude();
    fake.capture_guard = true;
    fake.acknowledge_by_echo = true;
    let (manager, deps, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_maintenance_input("c", "queued", None, None)
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    // The drain released the line while quiet; an autonomous turn was
    // reported before the writer's final check.
    let mut guard = take_guard(&session).await;
    assert!(
        !write_through(&mut guard, InputQuiescence::Busy),
        "the line must not reach the running turn"
    );
    let queued = deps.idle_queue_list("c").unwrap();
    assert_eq!(queued.len(), 1);
    assert_eq!(queued[0].delivery, DeliveryState::Pending);
    assert!(manager.get_queued_for_chat("c")[0].pause_reason.is_none());
    assert!(
        !manager.held_queue_turn_running("c"),
        "an unwritten prompt does not mark the chat working"
    );

    // The turn ends: the same prompt goes out again and is written.
    set(&session, InputQuiescence::Quiet);
    wake(&session);
    let mut guard = take_guard(&session).await;
    assert!(write_through(&mut guard, InputQuiescence::Quiet));
    assert!(manager.held_queue_turn_running("c"));
    assert_eq!(sent(&session), ["queued", "queued"]);
}

pub(in crate::chat_manager) async fn settle_tasks() {
    for _ in 0..20 {
        tokio::task::yield_now().await;
    }
}

pub(in crate::chat_manager) async fn held_codex_prompt() -> (Arc<ChatManager>, Arc<IdleTestSession>)
{
    let (manager, _deps, session) = fixture(codex()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    // A sub-agent keeps working after the parent turn, and its end is lost.
    set(&session, InputQuiescence::Busy);
    manager
        .send_message_with_queue_id("c", "held", None, None)
        .await
        .unwrap()
        .expect("queued while the child works");
    manager.drain_scheduled_queue("c").await.unwrap();
    settle_tasks().await;
    (manager, session)
}

pub(in crate::chat_manager) fn pause_reason(manager: &ChatManager) -> Option<String> {
    manager.get_queued_for_chat("c")[0].pause_reason.clone()
}

#[tokio::test(start_paused = true)]
async fn long_hold_is_surfaced_and_send_now_sends_it() {
    let (manager, session) = held_codex_prompt().await;
    tokio::time::advance(Duration::from_secs(25)).await;
    settle_tasks().await;
    assert_eq!(pause_reason(&manager), None);
    tokio::time::advance(Duration::from_secs(10)).await;
    settle_tasks().await;
    assert_eq!(
        pause_reason(&manager).as_deref(),
        Some(super::super::maintenance_queue_hold::HELD_REASON)
    );
    assert!(sent(&session).is_empty(), "the prompt stays queued");
    assert_eq!(manager.get_queued_for_chat("c")[0].held_by_work, Some(true));

    // Resume does not skip the wait; Send now does.
    manager.resume_maintenance_queue("c").await.unwrap();
    settle_tasks().await;
    assert!(sent(&session).is_empty());
    let head = manager.get_queued_for_chat("c")[0].message_id.clone();
    manager.send_held_queue_now("c", &head).await.unwrap();
    wait_until_sent(&session, 1).await;
    assert_eq!(sent(&session), ["held"]);
}

#[tokio::test(start_paused = true)]
async fn recheck_releases_a_hold_whose_wake_was_lost() {
    let (manager, session) = held_codex_prompt().await;
    tokio::time::advance(Duration::from_secs(35)).await;
    settle_tasks().await;
    assert!(pause_reason(&manager).is_some());
    // The work settled but no wake arrived.
    set(&session, InputQuiescence::Quiet);
    tokio::time::advance(Duration::from_secs(10)).await;
    wait_until_sent(&session, 1).await;
    assert!(manager.get_queued_for_chat("c").is_empty());
    assert!(manager.shared.surfaced_hold("c").is_none());
}
