use super::super::idle_compaction_tests::fixture;
use super::super::idle_test_session::IdleTestSession;
use super::super::maintenance_queue::wait_tests::finish_turn;
use super::super::maintenance_queue_quiescence::tests::{claude, codex, sent};
use super::*;
use crate::test_support::{FAIL_QUEUE_PAUSE, FakeDeps};
use mainframe_db::idle_compaction_queue::QueuePause;
use mainframe_types::sync::LockExt as _;

/// What clients, the store and the next dispatch see of chat `c`'s queue,
/// and of another chat's pause.
#[derive(Debug, PartialEq)]
struct QueueView {
    listed: Vec<(String, Option<String>)>,
    stored: Option<QueuePause>,
    results_pass: bool,
    retried_result_passes: bool,
    send_now: bool,
    working: bool,
    other_chat: (Option<String>, bool),
}

fn view(manager: &ChatManager, deps: &FakeDeps, head: &str) -> QueueView {
    let shared = &manager.shared;
    let listed = manager.get_queued_for_chat("c").into_iter();
    QueueView {
        listed: listed.map(|row| (row.content, row.pause_reason)).collect(),
        stored: deps.idle_queue_pause("c").unwrap(),
        results_pass: !shared.queue_input_paused("c", Some("other")),
        retried_result_passes: !shared.queue_input_paused("c", Some("row")),
        send_now: shared.release_forced("c", head),
        working: manager.get_chat("c").is_some_and(|chat| is_working(&chat)),
        other_chat: (
            shared.queue_pauses.get("d").map(|reason| reason.clone()),
            !shared.queue_input_paused("d", Some("row")),
        ),
    }
}

#[derive(Clone, Copy, Debug)]
enum Before {
    Nothing,
    /// A provider error paused the prompt queued behind the running turn.
    ErrorPause,
    /// A turn the user sent past an earlier Stop's pause, and a task result
    /// they retried past it.
    AdmittingPause,
    /// The user sent the held head now, past the work holding it.
    SendNow,
}

/// Chat `c` with a running turn and a prompt queued behind it, in the state
/// `before` names; another chat holds its own pause. Returns the head's uuid.
async fn arrange(manager: &ChatManager, deps: &FakeDeps, before: Before) -> String {
    let admitting = matches!(before, Before::AdmittingPause);
    if !admitting {
        let first = manager.send_message("c", "first", None, None);
        first.await.unwrap();
    }
    let held = manager.enqueue_maintenance_input("c", "held", None, None);
    held.await.unwrap();
    if admitting {
        manager.shared.pause_maintenance_queue("c", "Stopped");
        let next = manager.send_message("c", "next", None, None);
        next.await.unwrap();
        manager.shared.release_task_result("c", "row");
    }
    let head = deps.idle_queue_list("c").unwrap()[0].uuid.clone();
    match before {
        Before::ErrorPause => {
            manager
                .shared
                .pause_maintenance_queue("c", "Error: Provider error");
        }
        Before::SendNow => manager.force_release("c", &head),
        Before::Nothing | Before::AdmittingPause => {}
    }
    let other = &manager.shared;
    other
        .queue_pauses
        .insert("d".into(), "Error: Provider error".into());
    other.release_task_result("d", "row");
    head
}

/// A Stop the provider refuses, or whose pause cannot be saved, changes
/// nothing the queue had: its pause reason, what let task results past it,
/// a Send now release and, across a restart, what the store holds.
#[tokio::test]
async fn a_stop_that_fails_leaves_the_queue_as_it_found_it() {
    let cases = [
        ("refused, over an error pause", Before::ErrorPause, false),
        (
            "refused, over an admitting pause",
            Before::AdmittingPause,
            false,
        ),
        ("refused, over a Send now release", Before::SendNow, false),
        ("unsaved, with no pause", Before::Nothing, true),
        (
            "unsaved, over an admitting pause",
            Before::AdmittingPause,
            true,
        ),
    ];
    for (case, before, unsaved) in cases {
        let (manager, deps, session) = fixture(IdleTestSession::new()).await;
        let head = arrange(&manager, &deps, before).await;
        let found = view(&manager, &deps, &head);
        assert!(found.working, "{case}");

        let refusal = AdapterError::Message("the CLI ignored the interrupt".into());
        *session.interrupt_failure.lock_recover() = Some(refusal);
        FAIL_QUEUE_PAUSE.set(unsaved);
        let stopped = manager.stop_chat("c").await;
        FAIL_QUEUE_PAUSE.set(false);

        match stopped {
            Err(SendError::Store(_)) => assert!(unsaved, "{case}"),
            Err(SendError::Adapter(_)) => assert!(!unsaved, "{case}"),
            other => panic!("{case}: {other:?}"),
        }
        assert_eq!(view(&manager, &deps, &head), found, "{case}");

        manager.shared.queue_pauses.clear();
        manager.shared.pause_overrides.admits_results.clear();
        manager.shared.restore_queue_pause("c").unwrap();
        let restarted = view(&manager, &deps, &head);
        assert_eq!(
            (restarted.listed, restarted.results_pass),
            (found.listed, found.results_pass),
            "{case}: after a restart"
        );
    }
}

/// A pause the provider reports while a refused Stop is in flight is kept;
/// the interrupt's own pause is not.
#[tokio::test]
async fn a_pause_reported_while_a_stop_fails_stays() {
    let cases = [
        (
            "a provider error",
            claude(),
            true,
            Some("Error: Provider error"),
        ),
        ("nothing", claude(), false, None),
        ("nothing, as Codex stops", codex(), false, None),
    ];
    for (case, fake, provider_error, expected) in cases {
        let (manager, deps, session) = fixture(fake).await;
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        let held = manager.enqueue_maintenance_input("c", "held", None, None);
        held.await.unwrap();
        if provider_error {
            let sink = session.sink.lock_recover().clone().unwrap();
            *session.during_interrupt.lock_recover() = Some(Box::pin(async move {
                sink.on_error(AdapterError::Message("provider error".into()));
            }));
        }
        let refusal = AdapterError::Message("the CLI ignored the interrupt".into());
        *session.interrupt_failure.lock_recover() = Some(refusal);

        assert!(manager.stop_chat("c").await.is_err(), "{case}");
        let listed = manager.get_queued_for_chat("c");
        assert_eq!(listed[0].pause_reason.as_deref(), expected, "{case}");
        let stored = deps
            .idle_queue_pause("c")
            .unwrap()
            .map(|pause| pause.reason);
        assert_eq!(stored.as_deref(), expected, "{case}");
    }
}

/// With no turn queue, a Stop cancels the input queued in the app when it
/// began, once its turn stopped. A refused Stop keeps that input, which
/// goes out once; input queued while the Stop ran is never cancelled.
#[tokio::test(start_paused = true)]
async fn a_stop_without_a_turn_queue_cancels_queued_input_only_once_its_turn_stopped() {
    for refused in [true, false] {
        let mut fake = IdleTestSession::new();
        fake.inner.adapter = Some("plain".into());
        let (manager, deps, session) = fixture(fake).await;
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        let held = manager.enqueue_maintenance_input("c", "held", None, None);
        held.await.unwrap();
        let during = Arc::clone(&manager);
        *session.during_interrupt.lock_recover() = Some(Box::pin(async move {
            let queued = during.enqueue_maintenance_input("c", "during", None, None);
            queued.await.unwrap();
        }));
        if refused {
            let refusal = AdapterError::Message("the CLI ignored the interrupt".into());
            *session.interrupt_failure.lock_recover() = Some(refusal);
        }

        let stopped = manager.stop_chat("c").await;
        assert_eq!(stopped.is_err(), refused, "refused: {refused}");
        let kept = if refused {
            vec!["held", "during"]
        } else {
            vec!["during"]
        };
        let queued = deps.idle_queue_list("c").unwrap();
        let queued: Vec<_> = queued.iter().map(|input| input.content.as_str()).collect();
        assert_eq!(queued, kept, "refused: {refused}");

        finish_turn(&session, false);
        manager.drain_maintenance_queue("c").await.unwrap();
        let mut sends = vec!["first"];
        sends.extend(kept);
        assert_eq!(sent(&session), sends, "refused: {refused}");
        assert!(deps.idle_queue_list("c").unwrap().is_empty());
    }
}
