use mainframe_background_tasks::tracker::{BackgroundTaskTracker, TaskSeed};
use mainframe_types::background_task::{
    BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};

/// A sink over `cell`, whose exit ends the live tasks in `tracker`.
fn bg_harness(cell: Arc<Mutex<ActiveChat>>, tracker: Arc<BackgroundTaskTracker>) -> Harness {
    let deps = FakeDeps::arc();
    *deps.emitter.tracker.lock().unwrap() = Some(tracker);
    Harness::with_deps(deps, cell)
}

fn seed(id: &str, kind: BackgroundWorkKind, command: &str, description: &str) -> TaskSeed {
    TaskSeed {
        id: id.to_string(),
        kind,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: format!("tu-{id}"),
        command: command.to_string(),
        description: description.to_string(),
        workflow_name: None,
    }
}

#[test]
fn on_exit_stops_every_running_task() {
    let tracker = Arc::new(BackgroundTaskTracker::new());
    tracker.start(
        "chat-bg",
        seed("a-1", BackgroundWorkKind::Agent, "", "agent"),
        "/p/a-1".to_string(),
    );
    tracker.start(
        "chat-bg",
        seed("b-1", BackgroundWorkKind::Bash, "dev", ""),
        "/p/b-1".to_string(),
    );
    let h = bg_harness(
        cell_named("chat-bg", ProcessState::Working, None),
        tracker.clone(),
    );

    h.sink("chat-bg").on_exit(Some(0));

    assert!(tracker.list_live("chat-bg").is_empty());
    assert_eq!(
        tracker.get("chat-bg", "a-1").unwrap().status,
        BackgroundTaskStatus::Stopped
    );
    assert_eq!(
        tracker.get("chat-bg", "b-1").unwrap().status,
        BackgroundTaskStatus::Stopped
    );
}

#[test]
fn on_exit_does_not_touch_other_chats() {
    let tracker = Arc::new(BackgroundTaskTracker::new());
    tracker.start(
        "other-chat",
        seed("x-1", BackgroundWorkKind::Bash, "c", ""),
        "/p/x-1".to_string(),
    );
    let h = bg_harness(
        cell_named("chat-bg", ProcessState::Working, None),
        tracker.clone(),
    );

    h.sink("chat-bg").on_exit(Some(0));

    assert_eq!(tracker.list_live("other-chat").len(), 1);
}

#[test]
fn on_message_drain_turn_flips_idle_back_to_working() {
    let tracker = Arc::new(BackgroundTaskTracker::new());
    let cell = cell_named("chat-bg", ProcessState::Idle, None);
    let h = bg_harness(cell.clone(), tracker);

    let text = MessageContent::Leaf(LeafContent::Text {
        text: "drain-turn summary".to_string(),
        parent_tool_use_id: None,
    });
    h.sink("chat-bg").on_message(vec![text], None);

    assert_eq!(
        cell.lock().unwrap().chat.process_state,
        Some(Some(ProcessState::Working))
    );
    assert!(
        h.deps
            .store
            .updates
            .lock()
            .unwrap()
            .iter()
            .any(|(_, u)| { u.process_state == Some(Some(ProcessState::Working)) })
    );
    assert!(h.deps.events().iter().any(|e| matches!(
        e,
        DaemonEvent::ChatUpdated { chat, .. } if chat.process_state == Some(Some(ProcessState::Working))
    )));
}

#[test]
fn on_message_does_not_reflip_when_already_working() {
    let tracker = Arc::new(BackgroundTaskTracker::new());
    let cell = cell_named("chat-bg", ProcessState::Working, None);
    let h = bg_harness(cell, tracker);

    let text = MessageContent::Leaf(LeafContent::Text {
        text: "mid-turn message".to_string(),
        parent_tool_use_id: None,
    });
    h.sink("chat-bg").on_message(vec![text], None);

    assert!(
        !h.deps
            .events()
            .iter()
            .any(|e| matches!(e, DaemonEvent::ChatUpdated { .. }))
    );
    assert!(
        !h.deps
            .store
            .updates
            .lock()
            .unwrap()
            .iter()
            .any(|(_, u)| { u.process_state == Some(Some(ProcessState::Working)) })
    );
}

#[tokio::test]
async fn claude_auto_refusal_keeps_the_stored_and_next_spawn_mode() {
    use crate::test_support::FakeSession;
    use mainframe_types::settings::{ExecutionMode, PermissionMode};

    let session = FakeSession::with_activity(true, None);
    *session.effective_permission_mode.lock().unwrap() = Some(PermissionMode::Default);
    let cell = cell_named("chat-auto", ProcessState::Working, None);
    cell.lock().unwrap().session = Some(session);
    cell.lock().unwrap().chat.permission_mode = Some(ExecutionMode::Auto);
    let h = Harness::new(cell.clone());
    h.deps.store.insert(cell.lock().unwrap().chat.clone());
    h.sink("chat-auto").on_effective_permission_mode(true);

    let stored = h.deps.store.chats.lock().unwrap()["chat-auto"].clone();
    assert_eq!(stored.permission_mode, Some(ExecutionMode::Auto));
    assert!(stored.effective_permission_mode.is_none());
    assert!(h.deps.store.updates.lock().unwrap().is_empty());
    assert!(h.deps.events().iter().any(|event| matches!(
        event,
        DaemonEvent::ChatUpdated { chat, .. }
            if chat.permission_mode == Some(ExecutionMode::Auto)
                && chat.effective_permission_mode == Some(PermissionMode::Default)
    )));

    let next = FakeSession::with_activity(false, None);
    h.deps.set_session_to_return(next.clone());
    let mgr = crate::chat_manager::ChatManager::new(h.deps.clone());
    mgr.start_chat("chat-auto").await;
    let options = next.spawn_options.lock().unwrap();
    assert_eq!(
        options.as_ref().unwrap().permission_mode,
        Some(ExecutionMode::Auto)
    );
}

#[test]
fn live_refusal_can_arrive_before_the_requested_auto_is_stored() {
    use crate::test_support::FakeSession;
    use mainframe_types::settings::{ExecutionMode, PermissionMode};

    let session = FakeSession::with_activity(true, None);
    *session.effective_permission_mode.lock().unwrap() = Some(PermissionMode::AcceptEdits);
    let cell = cell_named("chat-auto", ProcessState::Working, None);
    cell.lock().unwrap().session = Some(session);
    cell.lock().unwrap().chat.permission_mode = Some(ExecutionMode::Default);
    let h = Harness::new(cell);
    h.sink("chat-auto").on_effective_permission_mode(true);

    assert!(h.deps.events().iter().any(|event| matches!(
        event,
        DaemonEvent::ChatUpdated { chat, .. }
            if chat.permission_mode == Some(ExecutionMode::Default)
                && chat.effective_permission_mode == Some(PermissionMode::AcceptEdits)
    )));
    let messages = h.messages();
    let cache = messages.lock().unwrap();
    assert!(cache.get("chat-auto").unwrap().iter().any(|message| {
        matches!(message.content.as_slice(), [MessageContent::Leaf(LeafContent::Text { text, .. })]
            if text == "Claude could not enable Auto. See the composer for the active mode.")
    }));
}
