//! A transcript read that fails is retried on a timer, never by the outbox
//! updates the failed read itself would cause.

use std::time::Duration;

use mainframe_types::orchestration::{OutboxDelivery, TaskDelivery};

use super::tests::{delivery, parent_sends, steered};
use crate::test_fixture::Fixture;
use crate::test_port::FakeSteer;

fn reads(f: &Fixture) -> usize {
    f.port.lock().steering.reads.len()
}

fn parent_changes(f: &Fixture) -> usize {
    f.port
        .lock()
        .changed
        .iter()
        .filter(|id| *id == "parent")
        .count()
}

async fn let_the_loop_run() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

#[tokio::test(start_paused = true)]
async fn an_unreadable_transcript_is_retried_on_a_backoff_not_on_its_own_updates() {
    let (f, task_id, _input) = steered(FakeSteer::Unconfirmed).await;
    {
        let mut port = f.port.lock();
        port.steering.transcript_fails = true;
        // The outbox's own updates reach the event loop, as in the daemon.
        port.announce_changes = true;
    }
    let event_loop = f.svc.spawn_event_loop();
    f.port.update("parent", |chat| chat.working = false);
    f.port.touch("parent");
    let_the_loop_run().await;
    assert_eq!(reads(&f), 1);
    let changes = parent_changes(&f);
    let_the_loop_run().await;
    assert_eq!(reads(&f), 1, "a failed read must not trigger the next one");
    assert_eq!(
        parent_changes(&f),
        changes,
        "the stalled entry must not flicker"
    );
    assert_eq!(
        f.svc.agent_outbox("parent")[0].delivery,
        Some(OutboxDelivery::Stalled)
    );

    // An unrelated event inside the backoff does not reread either.
    f.port.touch("parent");
    let_the_loop_run().await;
    assert_eq!(reads(&f), 1);

    // The timer retries once the backoff runs out.
    f.port.lock().steering.transcript_fails = false;
    tokio::time::advance(Duration::from_secs(60)).await;
    let_the_loop_run().await;
    assert_eq!(reads(&f), 2);
    assert_eq!(parent_sends(&f).len(), 1);
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Delivered);
    event_loop.abort();
}

#[tokio::test(start_paused = true)]
async fn a_lost_receipt_mid_turn_does_not_feed_the_event_loop() {
    let (f, _task_id, input) = steered(FakeSteer::AwaitingReceipt).await;
    {
        let mut port = f.port.lock();
        port.steering
            .receipts
            .insert(input, crate::ports::SteerReceipt::Lost);
        port.announce_changes = true;
    }
    let event_loop = f.svc.spawn_event_loop();
    f.port.touch("parent");
    let_the_loop_run().await;
    let changes = parent_changes(&f);
    let_the_loop_run().await;
    assert_eq!(parent_changes(&f), changes);
    assert_eq!(
        f.svc.agent_outbox("parent")[0].delivery,
        Some(OutboxDelivery::Stalled)
    );
    event_loop.abort();
}

#[tokio::test]
async fn restart_keeps_a_steer_with_an_unreadable_transcript_stalled() {
    let (f, task_id) = super::tests::restart_after_steer(|steering, _| {
        steering.transcript_fails = true;
    })
    .await;
    assert!(parent_sends(&f).is_empty());
    assert!(f.port.lock().steered.is_empty());
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Owed);
    assert_eq!(
        f.svc.agent_outbox("parent")[0].delivery,
        Some(OutboxDelivery::Stalled)
    );
}

#[tokio::test]
async fn manual_retry_reports_pending_until_an_unconfirmed_steer_can_be_checked() {
    let (f, task_id, _) = steered(FakeSteer::Unconfirmed).await;
    let entry = f.svc.agent_outbox("parent").remove(0);
    assert_eq!(
        f.svc.retry_task_delivery("parent", &entry.entry_id).await,
        Some(false)
    );
    assert_eq!(reads(&f), 0);

    f.port.update("parent", |parent| parent.working = false);
    f.port.lock().steering.transcript_fails = true;
    assert_eq!(
        f.svc.retry_task_delivery("parent", &entry.entry_id).await,
        Some(false)
    );
    assert_eq!(reads(&f), 1);
    assert!(parent_sends(&f).is_empty());

    f.port.lock().steering.transcript_fails = false;
    assert_eq!(
        f.svc.retry_task_delivery("parent", &entry.entry_id).await,
        Some(true)
    );
    assert_eq!(parent_sends(&f).len(), 1);
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Delivered);
}
