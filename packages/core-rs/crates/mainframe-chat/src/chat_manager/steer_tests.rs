//! A steer reaches the agent at once: it waits for no background agent and for
//! no message the person queued.
use super::super::idle_compaction_tests::fixture;
use super::super::idle_test_session::IdleTestSession;
use super::super::maintenance_queue::wait_tests::finish_turn;
use super::super::maintenance_queue_quiescence::tests::{
    claude, codex, sent, set, settle_tasks, take_guard, wait_until_sent, wake,
};
use super::super::prompt_submit::tests::{phase, prompt};
use super::*;
use crate::message_cache::PromptPhase;
use crate::test_support::FakeDeps;
use mainframe_adapter_api::adapter::{FirstWrite, InputQuiescence};
use std::sync::atomic::Ordering;
use std::time::Duration;

type Rig = (Arc<ChatManager>, Arc<FakeDeps>, Arc<IdleTestSession>);

async fn rig(mut fake: IdleTestSession) -> Rig {
    fake.can_steer = true;
    let rig = fixture(fake).await;
    assert!(rig.0.shared.manager.set(Arc::downgrade(&rig.0)).is_ok());
    rig
}

async fn submit(manager: &ChatManager, text: &str, route: PromptRoute) -> PromptAdmission {
    let submission = prompt(text, route, Some(text));
    manager.submit_prompt("c", submission).await.unwrap()
}

fn queued(deps: &FakeDeps) -> Vec<String> {
    let rows = deps.idle_queue_list("c").unwrap();
    rows.into_iter().map(|row| row.content).collect()
}

/// What each queue row shows clients: its text and whether it is a steer.
fn shown(manager: &ChatManager) -> Vec<(String, bool)> {
    let rows = manager.get_queued_for_chat("c").into_iter();
    rows.map(|row| (row.content, row.steered == Some(true)))
        .collect()
}

fn waits_for(manager: &ChatManager, text: &str) -> Option<String> {
    let mut rows = manager.get_queued_for_chat("c").into_iter();
    rows.find(|row| row.content == text)?.pause_reason
}

#[tokio::test(flavor = "multi_thread")]
async fn a_steer_with_no_turn_running_starts_one_past_agents_and_queued_messages() {
    for (name, fake, older) in [
        ("claude, only agents", claude(), false),
        ("claude, and an older queued message", claude(), true),
        ("codex, only agents", codex(), false),
        ("codex, and an older queued message", codex(), true),
    ] {
        let (manager, deps, session) = rig(fake).await;
        set(&session, InputQuiescence::Busy);
        if older {
            let held = submit(&manager, "older", PromptRoute::Hold).await;
            assert!(matches!(held, PromptAdmission::Held(..)), "{name}");
        }

        let steered = submit(&manager, "now", PromptRoute::Steer).await;

        assert!(matches!(steered, PromptAdmission::Inserted(_)), "{name}");
        assert_eq!(sent(&session), ["now"], "{name}");
        finish_turn(&session, false);
        settle_tasks().await;
        assert_eq!(sent(&session), ["now"], "{name}: Queue waits for agents");
        assert_eq!(queued(&deps).len(), usize::from(older), "{name}");

        set(&session, InputQuiescence::Quiet);
        wake(&session);
        if older {
            wait_until_sent(&session, 2).await;
            assert_eq!(sent(&session), ["now", "older"], "{name}");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_steer_joins_the_running_turn_past_an_older_queued_message() {
    let (manager, deps, session) = rig(codex()).await;
    submit(&manager, "work", PromptRoute::Hold).await;
    submit(&manager, "older", PromptRoute::Hold).await;
    submit(&manager, "now", PromptRoute::Steer).await;
    assert_eq!(*session.steered.lock_recover(), ["now"]);
    assert_eq!(sent(&session), ["work"]);
    assert_eq!(queued(&deps), ["older"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agents_steer_starts_a_turn_when_only_agents_run() {
    let (manager, _deps, session) = rig(claude()).await;
    set(&session, InputQuiescence::Busy);
    assert!(!manager.steer_message("c", "now").await.unwrap());
    assert_eq!(sent(&session), ["now"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_steer_held_by_compaction_goes_out_first_and_waits_for_no_agent() {
    let mut fake = claude();
    fake.acknowledge_by_echo = true;
    fake.capture_guard = true;
    let (manager, deps, session) = rig(fake).await;
    let compaction = manager.hold_maintenance("c").unwrap();
    submit(&manager, "older", PromptRoute::Hold).await;
    submit(&manager, "now", PromptRoute::Steer).await;
    assert!(sent(&session).is_empty());
    let rows = [("older".to_owned(), false), ("now".to_owned(), true)];
    assert_eq!(shown(&manager), rows);
    assert_eq!(
        waits_for(&manager, "now").as_deref(),
        Some("Waiting for compaction to finish")
    );

    set(&session, InputQuiescence::Busy);
    drop(compaction);
    manager.drain_scheduled_queue("c").await.unwrap();

    assert_eq!(sent(&session), ["now"]);
    assert_eq!(waits_for(&manager, "now"), None, "the agent has it");
    let mut writes = 0;
    let mut write = || {
        writes += 1;
        FirstWrite::Accepted
    };
    let mut check = take_guard(&session).await;
    check.admit(InputQuiescence::Busy, &mut write);
    assert_eq!(writes, 1, "the last check lets it past the agents too");
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    sink.on_queued_processed("now");
    assert_eq!(phase(&manager, "now"), Some(PromptPhase::Inserted));
    assert_eq!(queued(&deps), ["older"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_steer_during_an_interrupt_reaches_the_agent_when_it_ends_past_the_queue() {
    let (manager, deps, session) = rig(claude()).await;
    submit(&manager, "work", PromptRoute::Hold).await;
    submit(&manager, "older", PromptRoute::Hold).await;
    let (ended, wait) = tokio::sync::oneshot::channel::<()>();
    *session.during_interrupt.lock_recover() = Some(Box::pin(async {
        wait.await.unwrap();
    }));

    let steer = async {
        settle_tasks().await;
        let steer = submit(&manager, "now", PromptRoute::Steer);
        tokio::pin!(steer);
        let early = tokio::time::timeout(Duration::from_millis(50), &mut steer).await;
        assert!(early.is_err(), "the interrupt is still running");
        ended.send(()).unwrap();
        steer.await
    };
    let (stopped, steered) = tokio::join!(manager.interrupt_chat("c"), steer);

    stopped.unwrap();
    assert!(matches!(steered, PromptAdmission::Inserted(_)));
    assert_eq!(sent(&session), ["work"]);
    assert_eq!(*session.steered.lock_recover(), ["now"]);
    assert_eq!(queued(&deps), ["older"]);
}

/// The provider ended the turn first and the chat has not heard of it yet.
#[tokio::test(flavor = "multi_thread")]
async fn a_steer_that_meets_the_turns_end_goes_out_once_with_the_turns_result() {
    let (manager, deps, session) = rig(codex()).await;
    submit(&manager, "work", PromptRoute::Hold).await;
    set(&session, InputQuiescence::Busy);
    *session.turn_quiescence.lock_recover() = InputQuiescence::Busy;
    let ended = AdapterError::DeliveryRejected("turn ended".into());
    *session.steer_failure.lock_recover() = Some(ended);
    submit(&manager, "now", PromptRoute::Steer).await;
    assert_eq!(sent(&session), ["work"]);
    assert_eq!(
        waits_for(&manager, "now").as_deref(),
        Some("Waiting for the agent to finish")
    );

    *session.turn_quiescence.lock_recover() = InputQuiescence::Quiet;
    finish_turn(&session, false);
    wait_until_sent(&session, 2).await;
    manager.drain_scheduled_queue("c").await.unwrap();

    assert_eq!(sent(&session), ["work", "now"]);
    assert!(queued(&deps).is_empty());
}

/// A sub-agent that outlives the turn reports its work, which marks the chat
/// working again: there is no turn for a steer to join, or to wait for.
#[tokio::test(flavor = "multi_thread")]
async fn a_steer_waits_for_no_turn_when_only_a_sub_agents_output_marks_the_chat_working() {
    for (name, held_first) in [("sent now", false), ("held first", true)] {
        let (manager, deps, session) = rig(codex()).await;
        submit(&manager, "work", PromptRoute::Hold).await;
        finish_turn(&session, false);
        settle_tasks().await;
        set(&session, InputQuiescence::Busy);
        session.ready.store(!held_first, Ordering::SeqCst);
        let sink = session.sink.lock_recover().as_ref().unwrap().clone();
        sink.on_message(vec![], None);
        assert!(manager.held_queue_turn_running("c"), "{name}");

        submit(&manager, "older", PromptRoute::Hold).await;
        let refused = AdapterError::NoActiveTurn("c".into());
        *session.steer_failure.lock_recover() = Some(refused);
        submit(&manager, "now", PromptRoute::Steer).await;
        session.ready.store(true, Ordering::SeqCst);

        wait_until_sent(&session, 2).await;
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["work", "now"], "{name}");
        assert_eq!(queued(&deps), ["older"], "{name}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_provider_that_cannot_steer_keeps_the_queue() {
    let (manager, deps, session) = fixture(claude()).await;
    set(&session, InputQuiescence::Busy);
    let held = submit(&manager, "now", PromptRoute::Steer).await;
    assert!(matches!(held, PromptAdmission::Held(..)));
    assert!(sent(&session).is_empty());
    assert_eq!(queued(&deps), ["now"]);
    assert_eq!(shown(&manager), [("now".to_owned(), false)]);
    assert!(manager.steer_message("c", "again").await.unwrap(), "queued");
}

/// A steer the queue cannot send on is an ordinary row, with its Resume.
#[tokio::test(flavor = "multi_thread")]
async fn a_held_steer_shows_as_a_queued_row_once_the_queue_is_paused() {
    let (manager, _deps, session) = rig(claude()).await;
    session.ready.store(false, Ordering::SeqCst);
    submit(&manager, "now", PromptRoute::Steer).await;
    assert_eq!(shown(&manager), [("now".to_owned(), true)]);
    manager.shared.pause_maintenance_queue("c", "Session ended");
    assert_eq!(shown(&manager), [("now".to_owned(), false)]);
}
