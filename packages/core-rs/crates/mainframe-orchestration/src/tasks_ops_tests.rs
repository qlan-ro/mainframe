use std::sync::Arc;

use mainframe_types::orchestration::TaskStatus;
use serde_json::json;

use crate::errors::ErrorCode;
use crate::test_fixture::{delegated, finish, fixture};
use crate::test_support::call_ctx;
use crate::tools::Tool;

/// The sweep below a task happens after the task itself is stopping: its agent
/// may still be running and must not delegate behind the sweep.
#[tokio::test]
async fn a_task_being_cancelled_can_no_longer_delegate() {
    let f = fixture();
    let task = delegated(&f).await;
    let child_ctx = call_ctx(&f.svc, &task.child_chat_id);
    f.svc.begin_stop(&task.child_chat_id).await;
    let args = json!({ "task": "behind the sweep" });
    let err = Tool::DelegateTask
        .run(&f.svc, &child_ctx, args)
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
}

/// The child's own idle event may arrive while the cancel is under way.
#[tokio::test]
async fn a_task_is_cancelled_before_its_child_is_interrupted() {
    let f = fixture();
    let task = delegated(&f).await;
    f.port.lock().before_interrupt = Some(Arc::new({
        let tasks = f.tasks.clone();
        move || {
            let task = tasks.all().remove(0);
            assert_eq!(task.status, TaskStatus::Cancelled);
        }
    }));
    assert_eq!(f.svc.cancel_task(task, None).await.len(), 1);
    assert_eq!(f.port.lock().interrupted.len(), 1);
}

#[tokio::test]
async fn a_cancel_that_returns_a_finished_result_acknowledges_it() {
    let f = fixture();
    let task = delegated(&f).await;
    finish(&f, &task.child_chat_id, "answer").await;
    let args = json!({ "taskId": task.id });
    let out = Tool::TaskCancel.run(&f.svc, &f.ctx, args).await.unwrap();
    assert_eq!(out["summary"], "answer");
    assert!(!f.svc.outbox.has_for("parent"));
}

#[tokio::test]
async fn an_acknowledged_answer_survives_a_failed_child_read() {
    let f = fixture();
    let task = delegated(&f).await;
    finish(&f, &task.child_chat_id, "final answer").await;
    f.port.lock().chat_reads_fail = true;
    let args = json!({ "taskId": task.id });
    let reply = Tool::TaskStatus.run(&f.svc, &f.ctx, args).await.unwrap();
    assert_eq!(reply["summary"], "final answer");
    assert_eq!(reply["workState"], "result_available");
    for key in ["adapterId", "model", "permissionMode", "planMode"] {
        assert_eq!(reply.get(key), Some(&serde_json::Value::Null), "{key}");
    }
    assert!(f.svc.agent_outbox("parent").is_empty());
}

#[tokio::test]
async fn a_parent_hears_at_once_that_the_person_stopped_one_task() {
    for silent in [false, true] {
        let f = fixture();
        let task = delegated(&f).await;
        f.port.update("parent", |parent| parent.working = false);
        let stopped = f.svc.cancel_task_for_parent("parent", &task.id, silent);
        assert!(stopped.await.unwrap());
        let port = f.port.lock();
        let told = port.sent.iter().chain(&port.steered).any(|(chat, text)| {
            chat == "parent" && text.contains("status=\"cancelled\"") && text.contains("Go on")
        });
        assert_eq!(told, !silent, "silent: {silent}");
    }
}
