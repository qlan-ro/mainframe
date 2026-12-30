use std::sync::Arc;

use mainframe_types::orchestration::{TaskDelivery, TaskStatus};
use serde_json::json;

use super::run;
use crate::errors::ErrorCode;
use crate::test_fixture::fixture;

#[tokio::test]
async fn a_stop_that_lands_while_queued_for_the_tree_lock_cancels_nothing_new() {
    let f = fixture();
    let guard = f.svc.tree_locks.acquire(&f.ctx.caller.chat_id).await;

    let svc = f.svc.clone();
    let port = f.port.clone();
    let caller_id = f.ctx.caller.chat_id.clone();
    tokio::spawn(async move {
        tokio::task::yield_now().await;
        svc.mark_stopping(&caller_id);
        port.update(&caller_id, |c| c.working = false);
        drop(guard);
    });

    let err = run(&f.svc, &f.ctx, json!({ "task": "t" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(
        f.tasks.all().iter().all(|t| t.status.is_terminal()),
        "no task may be left running past the Stop"
    );
}

#[tokio::test]
async fn a_stop_during_record_cancels_the_task_before_its_prompt_is_sent() {
    let f = fixture();
    let svc = f.svc.clone();
    *f.tasks.before_insert.lock().unwrap() = Some(Box::pin(async move {
        assert!(svc.cascade_stop("parent", None).await.is_empty());
    }));

    let err = run(&f.svc, &f.ctx, json!({ "task": "t" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(f.port.lock().sent.is_empty());
    let tasks = f.tasks.all();
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0].status, TaskStatus::Cancelled);
    assert_eq!(tasks[0].delivery, TaskDelivery::Dropped);
}

#[tokio::test]
async fn a_stop_during_send_interrupts_the_child_even_if_recording_the_start_fails() {
    use std::sync::atomic::Ordering;

    let f = fixture();
    let svc = Arc::downgrade(&f.svc);
    let writes = f.tasks.fail_writes.clone();
    f.port.lock().before_send = Some(Arc::new(move || {
        svc.upgrade().unwrap().mark_stopping("parent");
        writes.store(true, Ordering::SeqCst);
        Box::pin(std::future::ready(()))
    }));

    let err = run(&f.svc, &f.ctx, json!({ "task": "t" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::OrchestrationError);
    let child = &f.tasks.all()[0].child_chat_id;
    assert_eq!(f.port.lock().interrupted, [child.as_str()]);
    assert!(!f.port.lock().chats[child].turn_running());
}

#[tokio::test]
async fn a_stop_during_send_cancels_the_recorded_task() {
    let f = fixture();
    let svc = f.svc.clone();
    f.port.lock().before_send = Some(Arc::new(move || {
        svc.mark_stopping("parent");
        Box::pin(std::future::ready(()))
    }));

    let err = run(&f.svc, &f.ctx, json!({ "task": "t" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    let tasks = f.tasks.all();
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0].status, TaskStatus::Cancelled);
    assert_eq!(tasks[0].delivery, TaskDelivery::Dropped);
    assert_eq!(
        f.port.lock().interrupted,
        vec![tasks[0].child_chat_id.clone()]
    );
}

#[tokio::test]
async fn a_non_project_caller_shares_its_directory_without_a_workspace_override() {
    use crate::ports::LaunchWorkspace;
    use mainframe_types::chat::NO_PROJECT_ID;

    let f = fixture();
    f.port.update("parent", |chat| {
        chat.project_id = NO_PROJECT_ID.into();
        chat.scratch_path = Some("/scratch/parent".into());
    });
    let out = run(&f.svc, &f.ctx, json!({ "task": "go" })).await.unwrap();
    assert_eq!(out["status"], "running");
    let child = out["childChatId"].as_str().unwrap();
    let state = f.port.lock();
    assert_eq!(state.chats[child].project_id, NO_PROJECT_ID);
    let shared = LaunchWorkspace::SharedScratch {
        scratch_path: "/scratch/parent".into(),
    };
    assert_eq!(state.launched[0].workspace, shared);
}

/// An install can take minutes: the calls return, and the prompts follow it.
#[tokio::test]
async fn a_task_whose_worktree_is_being_set_up_holds_neither_its_call_nor_the_next() {
    let f = fixture();
    let (done, setup) = tokio::sync::watch::channel(false);
    f.port.lock().setup = Some(setup);
    let args = json!({ "task": "t" });
    for _ in 0..2 {
        let call = run(&f.svc, &f.ctx, args.clone());
        let out = tokio::time::timeout(std::time::Duration::from_secs(5), call).await;
        assert_eq!(out.expect("the call waits").unwrap()["status"], "queued");
    }
    let mut tasks = f.tasks.all();
    f.svc.cancel_task(tasks.remove(0), None).await;
    assert!(f.port.lock().sent.is_empty());

    let running = || f.tasks.find(&tasks[0].id).unwrap().status == TaskStatus::Running;
    done.send_replace(true);
    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while !running() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the task never started");
    let state = f.port.lock();
    let sent: Vec<_> = state.sent.iter().map(|(chat, _)| chat).collect();
    assert_eq!(sent, [&tasks[0].child_chat_id]);
}
