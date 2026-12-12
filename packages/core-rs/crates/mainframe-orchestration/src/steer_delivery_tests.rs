use mainframe_types::orchestration::{OutboxDelivery, TaskDelivery, TaskStatus};

use crate::ports::SteerReceipt;
use crate::test_fixture::{Fixture, delegated, finish, fixture};
use crate::test_port::FakeSteer;
use crate::test_support::service_with_tasks;

/// A delegated task whose result went out as a steer reporting `outcome`.
pub(super) async fn steered(outcome: FakeSteer) -> (Fixture, String, String) {
    let f = fixture();
    {
        let mut port = f.port.lock();
        port.steer_fails = false;
        port.steering.outcome = outcome;
    }
    let task = delegated(&f).await;
    finish(&f, &task.child_chat_id, "the answer").await;
    assert_eq!(
        f.tasks.find(&task.id).unwrap().status,
        TaskStatus::Completed
    );
    let input = f.port.lock().steering.inputs[0].clone();
    (f, task.id, input)
}

pub(super) fn parent_sends(f: &Fixture) -> Vec<String> {
    f.port
        .lock()
        .sent
        .iter()
        .filter(|(id, _)| id == "parent")
        .map(|(_, text)| text.clone())
        .collect()
}

pub(super) fn delivery(f: &Fixture, task_id: &str) -> TaskDelivery {
    f.tasks.find(task_id).unwrap().delivery
}

fn recorded_attempt(f: &Fixture, task_id: &str) -> Option<String> {
    f.tasks.steer_attempts.lock().unwrap().get(task_id).cloned()
}

async fn parent_idles(f: &Fixture) {
    f.port.update("parent", |chat| chat.working = false);
    f.svc.try_flush("parent").await;
    f.svc.try_flush("parent").await;
}

#[tokio::test]
async fn a_steer_is_recorded_durably_before_it_settles() {
    let (f, task_id, input) = steered(FakeSteer::AwaitingReceipt).await;
    assert!(input.starts_with("mf-steer-"));
    assert_eq!(recorded_attempt(&f, &task_id), Some(input));
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Owed);
}

#[tokio::test]
async fn claude_steer_settles_on_its_receipt_not_on_the_write() {
    let (f, task_id, input) = steered(FakeSteer::AwaitingReceipt).await;
    // The parent's turn ends with the steer still unread: no second send.
    parent_idles(&f).await;
    assert!(parent_sends(&f).is_empty());
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Owed);

    f.port
        .lock()
        .steering
        .receipts
        .insert(input.clone(), SteerReceipt::Consumed);
    f.svc.try_flush("parent").await;
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Delivered);
    assert_eq!(recorded_attempt(&f, &task_id), None);
    assert!(f.svc.outbox.list_for("parent").is_empty());
    parent_idles(&f).await;
    assert!(parent_sends(&f).is_empty());
    assert_eq!(f.port.lock().steered.len(), 1);
}

#[tokio::test]
async fn subprocess_exit_before_the_receipt_falls_back_to_one_idle_delivery() {
    let (f, task_id, input) = steered(FakeSteer::AwaitingReceipt).await;
    f.port
        .lock()
        .steering
        .receipts
        .insert(input.clone(), SteerReceipt::Lost);
    // Still running: the transcript is not final yet.
    f.svc.try_flush("parent").await;
    assert!(f.port.lock().steering.reads.is_empty());
    assert_eq!(
        f.svc.agent_outbox("parent")[0].delivery,
        Some(OutboxDelivery::Stalled)
    );

    parent_idles(&f).await;
    assert_eq!(f.port.lock().steering.reads, [input]);
    assert_eq!(parent_sends(&f).len(), 1);
    assert!(parent_sends(&f)[0].contains("the answer"));
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Queued);
    assert_eq!(recorded_attempt(&f, &task_id), None);
    parent_idles(&f).await;
    assert_eq!(parent_sends(&f).len(), 1);
}

#[tokio::test]
async fn a_lost_receipt_the_provider_transcript_holds_is_not_sent_again() {
    let (f, task_id, input) = steered(FakeSteer::AwaitingReceipt).await;
    {
        let mut port = f.port.lock();
        port.steering
            .receipts
            .insert(input.clone(), SteerReceipt::Lost);
        port.steering.transcript.insert(input);
    }
    parent_idles(&f).await;
    assert!(parent_sends(&f).is_empty());
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Delivered);
    assert!(f.svc.outbox.list_for("parent").is_empty());
}

#[tokio::test(start_paused = true)]
async fn an_unreadable_transcript_keeps_the_steer_stalled_without_resending() {
    let (f, task_id, input) = steered(FakeSteer::Unconfirmed).await;
    f.port.lock().steering.transcript_fails = true;
    parent_idles(&f).await;
    assert!(parent_sends(&f).is_empty());
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Owed);
    assert_eq!(
        f.svc.agent_outbox("parent")[0].delivery,
        Some(OutboxDelivery::Stalled)
    );
    // The user cannot cancel what the provider may already hold.
    let entry = f.svc.agent_outbox("parent")[0].entry_id.clone();
    assert!(!f.svc.cancel_outbox_entry("parent", &entry).await);

    // One read per backoff, however often the parent flushes.
    let failed_reads = f.port.lock().steering.reads.len();
    assert_eq!(failed_reads, 1);
    f.port.lock().steering.transcript_fails = false;
    f.svc.try_flush("parent").await;
    assert_eq!(f.port.lock().steering.reads.len(), failed_reads);
    tokio::time::advance(std::time::Duration::from_secs(5)).await;
    f.svc.try_flush("parent").await;
    assert_eq!(f.port.lock().steering.reads.len(), failed_reads + 1);
    assert_eq!(f.port.lock().steering.reads.last(), Some(&input));
    assert_eq!(parent_sends(&f).len(), 1);
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Queued);
}

/// The daemon dies with a steer unsettled; the next one reads its record.
/// `transcript` sets up the provider's transcript for the steer's input.
pub(super) async fn restart_after_steer(
    transcript: impl FnOnce(&mut crate::test_port_steer::FakeSteering, &str),
) -> (Fixture, String) {
    let (f, task_id, input) = steered(FakeSteer::AwaitingReceipt).await;
    let port = crate::test_support::FakePort::new();
    let mut parent = port.add_chat("parent");
    parent.working = false;
    port.put(parent);
    transcript(&mut port.lock().steering, &input);
    let (svc, ctx) = service_with_tasks(port.clone(), f.tasks.clone(), "parent");
    svc.reconcile_boot().await;
    let reborn = Fixture {
        svc,
        ctx,
        port,
        tasks: f.tasks.clone(),
    };
    // Held until the parent runs again, then settled at its next idle.
    reborn.svc.try_flush("parent").await;
    assert!(reborn.port.lock().steering.reads.is_empty());
    reborn.port.update("parent", |chat| chat.working = true);
    crate::test_support::announce(&reborn.svc, "parent").await;
    parent_idles(&reborn).await;
    assert_eq!(reborn.port.lock().steering.reads, [input]);
    (reborn, task_id)
}

#[tokio::test]
async fn restart_settles_a_steer_the_provider_received_without_resending() {
    let (f, task_id) = restart_after_steer(|steering, input| {
        steering.transcript.insert(input.to_owned());
    })
    .await;
    assert!(parent_sends(&f).is_empty());
    assert!(f.port.lock().steered.is_empty());
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Delivered);
    assert_eq!(recorded_attempt(&f, &task_id), None);
}

#[tokio::test]
async fn restart_delivers_once_a_steer_the_provider_never_received() {
    let (f, task_id) = restart_after_steer(|_, _| {}).await;
    assert_eq!(parent_sends(&f).len(), 1);
    assert!(f.port.lock().steered.is_empty());
    assert_eq!(delivery(&f, &task_id), TaskDelivery::Queued);
    parent_idles(&f).await;
    assert_eq!(parent_sends(&f).len(), 1);
}

#[tokio::test]
async fn text_only_receipt_survives_partial_acknowledgement_and_restart() {
    for restart in [false, true] {
        let mut f = fixture();
        let a = delegated(&f).await;
        crate::test_fixture::delegate(&f, &f.ctx, "another").await;
        let b = f.tasks.all().into_iter().find(|t| t.id != a.id).unwrap();
        f.svc.hold("parent", crate::turn_flags::Hold::Boot);
        finish(&f, &a.child_chat_id, "first").await;
        finish(&f, &b.child_chat_id, "second").await;
        f.svc.release("parent");
        f.port.lock().steer_fails = false;
        f.port.lock().steering.outcome = FakeSteer::Unconfirmed;
        f.svc.try_flush("parent").await;
        let body = f.port.lock().steered[0].1.clone();
        assert!(body.contains(&a.id) && body.contains(&b.id));
        f.svc
            .acknowledge(&f.ctx, f.tasks.find(&a.id).unwrap())
            .await
            .unwrap();
        if restart {
            let (svc, ctx) = service_with_tasks(f.port.clone(), f.tasks.clone(), "parent");
            svc.reconcile_boot().await;
            svc.release("parent");
            f.svc = svc;
            f.ctx = ctx;
        }
        f.port.lock().steering.transcript.insert(body);
        parent_idles(&f).await;
        assert!(parent_sends(&f).is_empty());
        assert_eq!(delivery(&f, &a.id), TaskDelivery::Acknowledged);
        assert_eq!(delivery(&f, &b.id), TaskDelivery::Delivered);
    }
}
