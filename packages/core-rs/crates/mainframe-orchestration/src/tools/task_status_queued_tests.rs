//! Reading a result that already waits in the parent's chat queue.
use mainframe_types::orchestration::{TaskDelivery, TaskStatus};
use serde_json::json;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tokio::sync::Notify;

use super::*;
use crate::test_fixture::{delegate, finish, fixture};
use crate::test_support::{announce, call_ctx};

/// A result already in the parent's chat queue when the parent reads it.
#[tokio::test]
async fn reading_a_queued_result_withdraws_it_unless_it_went_out() {
    for (case, unsent, settled) in [
        ("still unsent", true, TaskDelivery::Acknowledged),
        ("already written", false, TaskDelivery::Queued),
    ] {
        let f = fixture();
        let out = delegate(&f, &f.ctx, "t").await;
        let task_id = out["taskId"].as_str().unwrap().to_string();
        f.port.update("parent", |c| c.working = false);
        finish(&f, out["childChatId"].as_str().unwrap(), "the answer").await;
        announce(&f.svc, "parent").await;
        let delivery = || f.tasks.find(&task_id).unwrap().delivery;
        assert_eq!(delivery(), TaskDelivery::Queued, "{case}");
        if unsent {
            let held = ("parent".to_owned(), task_id.clone());
            f.port.lock().unsent_results.push(held);
        }

        let list = run_status(&f.svc, &f.ctx, json!({})).await.unwrap();
        assert_eq!(list["tasks"][0]["taskId"], task_id);
        assert_eq!(delivery(), TaskDelivery::Queued, "{case}");
        let read = run_status(&f.svc, &f.ctx, json!({ "taskId": task_id }));
        assert_eq!(read.await.unwrap()["summary"], "the answer", "{case}");
        assert_eq!(delivery(), settled, "{case}");
        assert!(f.port.lock().unsent_results.is_empty(), "{case}");
    }
}

/// The read waits on the parent's queue holding no orchestration lock, so a
/// Stop cancelling another child is not stuck behind it. The reader's answer
/// is rechecked once the queue is held, and the queue's own write is the
/// acknowledgement: a failing task store does not undo it.
#[tokio::test]
async fn a_read_waiting_on_the_parents_queue_blocks_no_stop() {
    for (case, abandons, settled) in [
        ("reader waits", false, TaskDelivery::Acknowledged),
        ("reader leaves meanwhile", true, TaskDelivery::Queued),
    ] {
        let f = fixture();
        let out = delegate(&f, &f.ctx, "t").await;
        let task_id = out["taskId"].as_str().unwrap().to_string();
        f.port.update("parent", |c| c.working = false);
        finish(&f, out["childChatId"].as_str().unwrap(), "the answer").await;
        announce(&f.svc, "parent").await;
        let held = ("parent".to_owned(), task_id.clone());
        f.port.lock().unsent_results.push(held);
        let running = delegate(&f, &f.ctx, "u").await["taskId"]
            .as_str()
            .unwrap()
            .to_string();
        let (entered, release) = (Arc::new(Notify::new()), Arc::new(Notify::new()));
        let gate = (entered.clone(), release.clone());
        f.port.lock().before_withdraw = Some(Arc::new(move || {
            let (entered, release) = gate.clone();
            Box::pin(async move {
                entered.notify_one();
                release.notified().await;
            })
        }));
        let ctx = call_ctx(&f.svc, "parent");
        let abandoned = ctx.abandoned.clone();

        let read = run_status(&f.svc, &ctx, json!({ "taskId": task_id }));
        let stop = async {
            entered.notified().await;
            let task = f.tasks.find(&running).unwrap();
            let stop = tokio::time::timeout(Duration::from_secs(5), f.svc.cancel_task(task, None));
            let stopped = stop.await.is_ok();
            if abandons {
                abandoned.cancel();
            }
            f.tasks.fail_writes.store(true, Ordering::SeqCst);
            release.notify_one();
            stopped
        };
        let (read, stopped) = tokio::join!(read, stop);
        assert!(stopped, "{case}: the Stop waited on the read");
        assert_eq!(read.unwrap()["summary"], "the answer", "{case}");
        let delivery = f.tasks.find(&task_id).unwrap().delivery;
        assert_eq!(delivery, settled, "{case}");
    }
}

async fn waiting_lead(delivery: TaskDelivery) -> (crate::test_fixture::Fixture, String, String) {
    let f = fixture();
    let lead = crate::test_fixture::delegated(&f).await;
    let ctx = call_ctx(&f.svc, &lead.child_chat_id);
    let sub = delegate(&f, &ctx, "sub").await;
    finish(&f, &lead.child_chat_id, "waiting for the subtask").await;
    if delivery == TaskDelivery::Owed {
        f.svc.hold(&lead.child_chat_id);
    }
    f.port.lock().send_marks_working = false;
    finish(&f, sub["childChatId"].as_str().unwrap(), "sub done").await;
    let sub_id = sub["taskId"].as_str().unwrap();
    assert_eq!(f.tasks.find(sub_id).unwrap().delivery, delivery);
    announce(&f.svc, &lead.child_chat_id).await;
    (f, lead.id, lead.child_chat_id)
}

#[tokio::test]
async fn an_owed_subtask_still_counts_as_waiting_for_children() {
    let (f, lead, _) = waiting_lead(TaskDelivery::Owed).await;
    let args = json!({"taskId": lead});
    let view = run_status(&f.svc, &f.ctx, args).await.unwrap();
    assert_eq!(view["workState"], "waiting_for_children");
}

#[tokio::test(start_paused = true)]
async fn the_lead_stays_running_while_a_steer_attempt_is_being_recorded() {
    let f = fixture();
    let lead = crate::test_fixture::delegated(&f).await;
    let chat = &lead.child_chat_id;
    let ctx = call_ctx(&f.svc, chat);
    let sub = delegate(&f, &ctx, "sub").await;
    let entered = Arc::new(Notify::new());
    let release = Arc::new(Notify::new());
    let gate = (entered.clone(), release.clone());
    *f.tasks.before_steer_attempt.lock().unwrap() = Some(Box::pin(async move {
        gate.0.notify_one();
        gate.1.notified().await;
    }));

    let delivery = finish(&f, sub["childChatId"].as_str().unwrap(), "sub done");
    let probe = async {
        entered.notified().await;
        f.port.update(chat, |c| c.working = false);
        let advance = f.svc.advance(&lead.id, None);
        let result = tokio::time::timeout(Duration::from_secs(1), advance).await;
        release.notify_one();
        result
    };
    let (_, result) = tokio::join!(delivery, probe);
    assert_eq!(f.tasks.find(&lead.id).unwrap().status, TaskStatus::Running);
    assert_eq!(result.unwrap().unwrap().status, TaskStatus::Running);
}

#[tokio::test]
async fn a_consumed_steer_does_not_block_the_lead_after_a_failed_delivery_write() {
    use crate::ports::SteerReceipt;
    use crate::test_port::FakeSteer;

    let f = fixture();
    let lead = crate::test_fixture::delegated(&f).await;
    let chat = &lead.child_chat_id;
    let ctx = call_ctx(&f.svc, chat);
    let sub = delegate(&f, &ctx, "sub").await;
    {
        let mut port = f.port.lock();
        port.steer_fails = false;
        port.steering.outcome = FakeSteer::AwaitingReceipt;
    }
    finish(&f, sub["childChatId"].as_str().unwrap(), "sub done").await;
    let input = f.port.lock().steering.inputs[0].clone();
    f.port
        .lock()
        .steering
        .receipts
        .insert(input, SteerReceipt::Consumed);
    f.tasks.fail_writes.store(true, Ordering::SeqCst);
    f.svc.try_flush(chat).await;
    f.tasks.fail_writes.store(false, Ordering::SeqCst);
    let row = f.tasks.find(sub["taskId"].as_str().unwrap()).unwrap();
    assert_eq!(row.delivery, TaskDelivery::Owed);
    assert!(f.svc.agent_outbox(chat).is_empty());

    finish(&f, chat, "final report").await;
    let args = json!({"taskId": lead.id});
    let view = run_status(&f.svc, &f.ctx, args).await.unwrap();
    assert_eq!(view["status"], "completed");
    assert_eq!(view["summary"], "final report");
}

#[tokio::test]
async fn an_idle_failure_finishes_the_lead_even_with_a_queued_result() {
    use mainframe_types::chat::{ChatMessageType, MessageContent, MessageContentNode};

    let (f, lead, chat) = waiting_lead(TaskDelivery::Queued).await;
    {
        let mut port = f.port.lock();
        let message = port.messages.get_mut(&chat).unwrap().last_mut().unwrap();
        message.r#type = ChatMessageType::Error;
        message.content = vec![MessageContent::Node(MessageContentNode::Error {
            message: "provider exited".into(),
            parent_tool_use_id: None,
        })];
    }
    let view = run_status(&f.svc, &f.ctx, json!({"taskId": lead}))
        .await
        .unwrap();
    assert_eq!(view["status"], "failed");
    assert_eq!(view["error"], "provider exited");
}

#[tokio::test]
async fn draining_a_result_after_the_idle_read_keeps_the_lead_running() {
    let (f, lead, chat) = waiting_lead(TaskDelivery::Queued).await;
    let port = f.port.clone();
    let tasks = f.tasks.clone();
    let target = chat.clone();
    f.port.lock().after_next_chat_read = Some(Box::new(move || {
        port.update(&target, |c| c.working = true);
        tasks.deliver_queued_results(&target);
    }));

    let args = json!({"taskId": lead});
    let view = run_status(&f.svc, &f.ctx, args.clone()).await.unwrap();
    assert_eq!(view["status"], "running");
    assert_eq!(view["workState"], "working");
    assert!(view["summary"].is_null());

    finish(&f, &chat, "final report").await;
    let view = run_status(&f.svc, &f.ctx, args).await.unwrap();
    assert_eq!(view["summary"], "final report");
}

#[tokio::test]
async fn a_queued_subtask_result_cannot_complete_the_lead_with_interim_text() {
    let (f, lead, chat) = waiting_lead(TaskDelivery::Queued).await;
    let args = json!({"taskId": lead});
    let view = run_status(&f.svc, &f.ctx, args.clone()).await.unwrap();
    assert_eq!(view["status"], "running");
    assert_eq!(view["workState"], "waiting_for_children");
    assert!(f.svc.agent_outbox("parent").is_empty());

    f.port.update(&chat, |c| c.working = true);
    finish(&f, &chat, "final report").await;
    let view = run_status(&f.svc, &f.ctx, args).await.unwrap();
    assert_eq!(view["status"], "completed");
    assert_eq!(view["summary"], "final report");
}
