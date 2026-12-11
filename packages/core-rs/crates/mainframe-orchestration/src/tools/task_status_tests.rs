use mainframe_types::orchestration::{TaskDelivery, TaskStatus};
use serde_json::json;

use super::*;
use crate::errors::ErrorCode;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::policy::SUMMARY_CAP;
use crate::test_fixture::{delegate, finish, fixture};
use crate::test_support::{announce, call_ctx};

#[test]
fn schemas_match_the_input_structs() {
    let status = json!({ "taskId": "t", "waitMs": 0 });
    assert_eq!(
        schema_properties(&status_definition().input_schema),
        fixture_keys(&status)
    );
    assert!(parse_args::<StatusInput>(status).is_ok());
    assert!(parse_args::<StatusInput>(json!({ "waitMs": 5 })).is_err());
    let cancel = json!({ "taskId": "t", "reason": "r" });
    assert_eq!(
        schema_properties(&cancel_definition().input_schema),
        fixture_keys(&cancel)
    );
    assert!(parse_args::<CancelInput>(cancel).is_ok());
    assert!(parse_args::<CancelInput>(json!({})).is_err());
}

#[tokio::test]
async fn reading_a_finished_task_acknowledges_its_delivery() {
    let f = fixture();
    let out = delegate(&f, &f.ctx, "t").await;
    let (task_id, child) = (
        out["taskId"].as_str().unwrap().to_string(),
        out["childChatId"].as_str().unwrap().to_string(),
    );
    finish(&f, &child, "the answer").await;
    let read = run_status(&f.svc, &f.ctx, json!({ "taskId": task_id }))
        .await
        .unwrap();
    assert_eq!(read["status"], "completed");
    assert_eq!(read["summary"], "the answer");
    assert_eq!(read["workState"], "result_available");
    assert_eq!(
        f.tasks.find(&task_id).unwrap().delivery,
        TaskDelivery::Acknowledged
    );

    let prompts = f.port.lock().sent.len();
    f.port.update("parent", |c| c.working = false);
    announce(&f.svc, "parent").await;
    assert_eq!(
        f.port.lock().sent.len(),
        prompts,
        "an acknowledged result is not sent again"
    );

    let listed = run_status(&f.svc, &f.ctx, json!({})).await.unwrap();
    assert_eq!(listed["tasks"].as_array().unwrap().len(), 1);
}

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

        let read = run_status(&f.svc, &f.ctx, json!({ "taskId": task_id }));
        assert_eq!(read.await.unwrap()["summary"], "the answer", "{case}");
        assert_eq!(delivery(), settled, "{case}");
        assert!(f.port.lock().unsent_results.is_empty(), "{case}");
    }
}

#[tokio::test]
async fn another_parents_task_is_not_found() {
    let f = fixture();
    let task_id = delegate(&f, &f.ctx, "t").await["taskId"]
        .as_str()
        .unwrap()
        .to_string();
    f.port.add_chat("stranger");
    let stranger = call_ctx(&f.svc, "stranger");
    let err = run_status(&f.svc, &stranger, json!({ "taskId": task_id }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::TaskNotFound);
}

#[tokio::test]
async fn user_cancellation_is_scoped_to_the_parent_chat() {
    let f = fixture();
    let task_id = delegate(&f, &f.ctx, "t").await["taskId"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(
        !f.svc
            .cancel_task_for_parent("stranger", &task_id)
            .await
            .unwrap()
    );
    assert_eq!(f.tasks.find(&task_id).unwrap().status, TaskStatus::Running);
    assert!(
        f.svc
            .cancel_task_for_parent("parent", &task_id)
            .await
            .unwrap()
    );
    assert_eq!(
        f.tasks.find(&task_id).unwrap().status,
        TaskStatus::Cancelled
    );
}

#[tokio::test]
async fn cancel_stops_descendants_first_and_drops_their_deliveries() {
    let f = fixture();
    let out = delegate(&f, &f.ctx, "lead").await;
    let (task_id, child) = (
        out["taskId"].as_str().unwrap().to_string(),
        out["childChatId"].as_str().unwrap().to_string(),
    );
    let child_ctx = call_ctx(&f.svc, &child);
    let grand = delegate(&f, &child_ctx, "sub").await;
    let grand_task = grand["taskId"].as_str().unwrap().to_string();
    let grand_chat = grand["childChatId"].as_str().unwrap().to_string();

    let out = run_cancel(
        &f.svc,
        &f.ctx,
        json!({ "taskId": task_id, "reason": "enough" }),
    )
    .await
    .unwrap();
    assert_eq!(out["status"], "cancelled");
    assert_eq!(out["cancelledDescendantTaskIds"], json!([grand_task]));
    let interrupted = f.port.lock().interrupted.clone();
    assert_eq!(interrupted, vec![grand_chat, child.clone()]);
    for id in [&task_id, &grand_task] {
        let task = f.tasks.find(id).unwrap();
        assert_eq!(task.status, TaskStatus::Cancelled);
        assert_eq!(task.delivery, TaskDelivery::Dropped);
    }
    assert_eq!(
        f.tasks.find(&task_id).unwrap().cancel_reason.as_deref(),
        Some("enough")
    );
    assert!(!f.svc.outbox.has_for("parent") && !f.svc.outbox.has_for(&child));
}

#[tokio::test]
async fn a_stop_cascades_and_rejects_a_late_call_from_the_stopped_turn() {
    let f = fixture();
    let child = delegate(&f, &f.ctx, "t").await["childChatId"]
        .as_str()
        .unwrap()
        .to_string();
    let cancelled = f.svc.cascade_stop("parent", None).await;
    assert_eq!(cancelled.len(), 1);
    assert!(f.port.lock().interrupted.contains(&child));
    let late = call_ctx(&f.svc, "parent");
    let err = crate::tools::delegate_task::run(&f.svc, &late, json!({ "task": "again" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
}

/// Fifty results at the summary cap are far over what one result may carry.
#[tokio::test]
async fn the_task_list_stays_within_the_result_budget() {
    let f = fixture();
    let out = delegate(&f, &f.ctx, "t").await;
    let child = out["childChatId"].as_str().unwrap().to_string();
    finish(&f, &child, &"x".repeat(SUMMARY_CAP)).await;
    let finished = f.tasks.all().remove(0);
    f.tasks
        .rows
        .lock()
        .unwrap()
        .extend((1..50).map(|n| DelegatedTask {
            id: format!("task_{n}"),
            ..finished.clone()
        }));
    let out = run_status(&f.svc, &f.ctx, json!({})).await.unwrap();
    assert!(out.to_string().len() <= RESULT_BUDGET_BYTES);
    let listed = out["tasks"].as_array().unwrap();
    assert_eq!(listed[0]["taskId"], "task_49", "newest first");
    assert!(listed.len() > 20, "only {} listed", listed.len());
    assert_eq!(
        listed[0]["summary"].as_str().unwrap().len(),
        LIST_TEXT_CHARS
    );
    assert_eq!(
        f.tasks.find(&finished.id).unwrap().delivery,
        TaskDelivery::Owed,
        "a cut summary is not the result"
    );
}

/// The task's result was already on its way when the cancel arrived.
#[tokio::test]
async fn cancelling_a_task_that_just_finished_keeps_its_delivery() {
    let f = fixture();
    let out = delegate(&f, &f.ctx, "t").await;
    let child = out["childChatId"].as_str().unwrap().to_string();
    let stale = f.tasks.all().remove(0);
    finish(&f, &child, "answer").await;
    assert!(f.svc.cancel_task(stale.clone(), None).await.is_empty());
    let task = f.tasks.find(&stale.id).unwrap();
    assert_eq!(task.status, TaskStatus::Completed);
    assert_eq!(task.delivery, TaskDelivery::Owed);
    assert!(f.svc.outbox.has_for("parent"));
    assert!(
        f.port.lock().interrupted.is_empty(),
        "a child that is done may be in a turn its user started"
    );
}

#[tokio::test]
async fn status_that_discovers_completion_claims_it_before_a_steer() {
    let f = fixture();
    f.port.lock().steer_fails = false;
    let task = crate::test_fixture::delegated(&f).await;
    f.port
        .update(&task.child_chat_id, |chat| chat.working = false);

    let read = run_status(&f.svc, &f.ctx, json!({ "taskId": task.id }))
        .await
        .unwrap();
    assert_eq!(read["status"], "completed");
    assert_eq!(
        f.tasks.find(&task.id).unwrap().delivery,
        TaskDelivery::Acknowledged
    );
    assert!(f.port.lock().steered.is_empty());
    assert!(f.svc.outbox.list_for("parent").is_empty());
}
