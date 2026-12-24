//! A delegated child's completion handed to its parent end to end: the MCP
//! `delegate_task` call, the orchestration service, the daemon port
//! (`DaemonOrchestrationPort`), the real `ChatManager` and its durable queue,
//! over a live stub session (`orchestration_handoff_support.rs`).

use std::sync::atomic::Ordering;

use mainframe_orchestration::ports::TaskStore;
use mainframe_types::chat::{NO_PROJECT_ID, NewChat};
use mainframe_types::orchestration::{TaskDelivery, TaskStatus};

use super::support::{Handoff, until};

#[tokio::test(flavor = "multi_thread")]
async fn a_provider_refusing_input_refuses_the_steer_and_the_result_reaches_the_parent_once_after_it()
 {
    let (mut h, task) = Handoff::start(false).await;
    h.live().not_ready.store(true, Ordering::SeqCst);
    h.stop_event_pump().await;

    h.end_turn(&task.child_chat_id);
    h.until_idle(&task.child_chat_id).await;
    // The child's completion event awaits the parent flush that attempts the steer.
    h.announce(&task.child_chat_id).await;
    assert_eq!(h.task(&task.id).await.status, TaskStatus::Completed);
    let svc = h.ctx.chat.orchestration.clone();
    // The readiness gate refused the steer: owed, kept, nothing written.
    assert_eq!(h.task(&task.id).await.delivery, TaskDelivery::Owed);
    assert!(h.result_steers().is_empty());
    assert!(h.store.owed_steer_attempts().await.unwrap().is_empty());
    assert_eq!(svc.agent_outbox(&h.parent).len(), 1);

    h.start_event_pump();
    h.live().not_ready.store(false, Ordering::SeqCst);
    // A refused result waits for idle; it is not steered on a later event.
    h.announce(&h.parent).await;
    assert!(h.result_steers().is_empty());
    h.end_turn(&h.parent);
    h.task_until(&task.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    until(|| h.result_sends(&task.id) == 1).await;
    h.announce(&h.parent).await;
    assert_eq!(h.result_sends(&task.id), 1);
    assert!(h.result_steers().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_parent_is_never_claimed_for_compaction_and_gets_the_result_by_steer() {
    let (h, task) = Handoff::start(false).await;
    let chats = &h.ctx.chat.chat_manager;
    assert!(chats.hold_maintenance(&h.parent).is_none());

    h.end_turn(&task.child_chat_id);
    h.task_until(&task.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    assert_eq!(h.result_steers().len(), 1);
    assert_eq!(h.result_sends(&task.id), 0);
    assert!(chats.hold_maintenance(&h.parent).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_result_for_a_compacting_idle_parent_waits_durably_and_is_sent_once_after() {
    let (h, task) = Handoff::start(false).await;
    let chats = h.ctx.chat.chat_manager.clone();
    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    let hold = h.hold_maintenance().await;

    h.end_turn(&task.child_chat_id);
    // Handed to the chat's durable queue, which the compaction holds.
    h.task_until(&task.id, |t| t.delivery == TaskDelivery::Queued)
        .await;
    let held = chats
        .get_chat(&h.parent)
        .unwrap()
        .orchestration
        .agent_outbox
        .unwrap();
    assert_eq!(held.len(), 1);
    assert!(held[0].system_originated);
    assert_eq!(held[0].preview, "Task: Review the change");
    h.announce(&h.parent).await;
    assert_eq!(h.result_sends(&task.id), 0);

    drop(hold);
    until(|| h.result_sends(&task.id) == 1).await;
    h.task_until(&task.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    h.announce(&h.parent).await;
    assert_eq!(h.result_sends(&task.id), 1);
    assert!(h.result_steers().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_result_the_parent_reads_through_task_status_is_never_sent() {
    let (h, task) = Handoff::start(false).await;
    let chats = h.ctx.chat.chat_manager.clone();
    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    let hold = h.hold_maintenance().await;
    h.end_turn(&task.child_chat_id);
    h.task_until(&task.id, |t| t.delivery == TaskDelivery::Queued)
        .await;

    let args = serde_json::json!({"taskId": task.id});
    let read = h.call(&h.parent, "task_status", args).await;
    assert_eq!(read["status"], "completed");
    assert_eq!(h.task(&task.id).await.delivery, TaskDelivery::Acknowledged);
    let parent = chats.get_chat(&h.parent).unwrap();
    assert!(parent.orchestration.agent_outbox.is_none());

    drop(hold);
    chats
        .send_message(&h.parent, "next", None, None)
        .await
        .unwrap();
    let sends = || {
        h.live()
            .sent()
            .into_iter()
            .filter(|(chat, _)| *chat == h.parent)
    };
    until(|| sends().any(|(_, text)| text.contains("next"))).await;
    assert_eq!(h.result_sends(&task.id), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unread_steer_stays_owed_until_claude_replays_it_or_exits() {
    // Replayed input settles the steer; an exit loses it, so it is sent at idle.
    for (replayed, expected_sends) in [(true, 0), (false, 1)] {
        let (h, task) = Handoff::start(true).await;
        h.end_turn(&task.child_chat_id);
        until(|| !h.result_steers().is_empty()).await;
        let (text, uuid) = h.result_steers().remove(0);
        let uuid = uuid.expect("a steer names its input");
        assert!(text.contains(&task.id));
        // Written to stdin, not read: still owed, and the attempt is on disk.
        assert_eq!(h.task(&task.id).await.delivery, TaskDelivery::Owed);
        assert_eq!(
            h.store.owed_steer_attempts().await.unwrap(),
            [(task.id.clone(), uuid.clone())]
        );

        let parent = h.live().sink(&h.parent);
        if replayed {
            parent.on_queued_processed(&uuid);
        } else {
            parent.on_exit(Some(1));
        }
        h.task_until(&task.id, |t| t.delivery == TaskDelivery::Delivered)
            .await;
        if replayed {
            h.end_turn(&h.parent);
            h.until_idle(&h.parent).await;
        }
        until(|| h.result_sends(&task.id) == expected_sends).await;
        assert!(h.store.owed_steer_attempts().await.unwrap().is_empty());
        h.announce(&h.parent).await;
        let sends = h.result_sends(&task.id);
        assert_eq!(sends, expected_sends, "replayed: {replayed}");
        assert_eq!(h.result_steers().len(), 1, "replayed: {replayed}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_child_with_provider_work_left_stays_running_until_it_ends() {
    let (h, task) = Handoff::start(false).await;
    h.live().work_busy.store(true, Ordering::SeqCst);
    h.end_turn(&task.child_chat_id);
    h.until_idle(&task.child_chat_id).await;
    h.announce(&task.child_chat_id).await;
    assert_eq!(h.task(&task.id).await.status, TaskStatus::Running);
    assert!(h.result_steers().is_empty());

    // The background command ends, and its follow-up turn with it.
    h.live().work_busy.store(false, Ordering::SeqCst);
    h.announce(&task.child_chat_id).await;
    h.task_until(&task.id, |t| t.status == TaskStatus::Completed)
        .await;
    until(|| h.result_steers().len() == 1).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_late_codex_terminal_exit_releases_a_waiting_parent() {
    use crate::chat_test_support::StubAdapter;
    use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
    use mainframe_types::chat::ProcessState;
    use serde_json::json;

    let (h, parent_task) = Handoff::start(false).await;
    let parent = &parent_task.child_chat_id;
    let adapter = StubAdapter::live("codex");
    let registry = &h.ctx.core.adapter_registry;
    registry.register(adapter.clone());
    registry.seed_static_snapshots();
    registry.refresh_all().await;
    let task = h.delegate(parent, "codex").await;
    let child = &task.child_chat_id;
    let live = adapter.live.as_ref().unwrap();
    until(|| live.has_sink(child)).await;
    let sink = live.sink(child);
    let mut state = CodexSessionState::default();
    live.work_busy.store(true, Ordering::SeqCst);
    let mut command = finish_codex_turn_with_terminal(&sink, &mut state);
    h.end_turn(parent);
    h.announce(parent).await;
    let chats = &h.ctx.chat.chat_manager;
    let status = h
        .call(&h.parent, "task_status", json!({"taskId":parent_task.id}))
        .await;
    assert_eq!(status["workState"], "waiting_for_children");

    command["item"]["status"] = json!("completed");
    command["item"]["exitCode"] = json!(0);
    handle_notification("item/completed", &command, &sink, &mut state);
    live.work_busy.store(false, Ordering::SeqCst);
    assert_eq!(
        chats.get_chat(child).unwrap().process_state,
        Some(Some(ProcessState::Idle))
    );
    // The stub needs an explicit quiescence signal to advance delivery.
    h.announce(child).await;
    h.task_until(&task.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    h.end_turn(parent);
    h.task_until(&parent_task.id, |t| t.status == TaskStatus::Completed)
        .await;
    until(|| h.result_steers().len() == 1).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_child_of_a_chat_without_a_project_runs_in_that_chats_directory() {
    let h = Handoff::parent(false, None).await;
    let chats = &h.ctx.chat.chat_manager;
    let loose = NewChat {
        project_id: NO_PROJECT_ID.into(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    let parent = chats.create_chat(loose).await.unwrap().id;
    chats
        .send_message(&parent, "work", None, None)
        .await
        .unwrap();
    let task = h.delegate(&parent, "claude").await;
    until(|| h.live().has_sink(&task.child_chat_id)).await;

    let runs_in = |chat: &str| {
        let session = chats.get_session_for_chat(chat).unwrap();
        session.project_path().to_owned()
    };
    assert_eq!(runs_in(&task.child_chat_id), runs_in(&parent));
}

fn finish_codex_turn_with_terminal(
    sink: &std::sync::Arc<dyn mainframe_adapter_api::SessionSink>,
    state: &mut mainframe_adapter_codex::event_mapper::CodexSessionState,
) -> serde_json::Value {
    use mainframe_adapter_codex::event_mapper::handle_notification;
    use serde_json::json;

    let turn = json!({"turn":{"id":"t1","status":"completed","items":[]}});
    let command = json!({"turnId":"t1","item":{
        "type":"commandExecution","id":"exec-1","command":"sleep 20",
        "status":"inProgress","processId":"42","aggregatedOutput":null
    }});
    handle_notification("turn/started", &turn, sink, state);
    handle_notification("item/started", &command, sink, state);
    handle_notification(
        "item/completed",
        &json!({"turnId":"t1","item":{
            "type":"agentMessage","id":"answer","text":"Done"
        }}),
        sink,
        state,
    );
    handle_notification("turn/completed", &turn, sink, state);
    command
}
