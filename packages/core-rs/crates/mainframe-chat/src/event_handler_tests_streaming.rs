#[test]
fn an_exit_stops_every_task_of_its_own_chat() {
    use mainframe_background_tasks::tracker::{BackgroundTaskTracker, TaskSeed};
    use mainframe_types::background_task::{
        BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
    };
    let tracker = Arc::new(BackgroundTaskTracker::new());
    let tasks = [
        ("c1", "a-1", BackgroundWorkKind::Agent),
        ("c1", "b-1", BackgroundWorkKind::Bash),
        ("other-chat", "x-1", BackgroundWorkKind::Bash),
    ];
    for (chat_id, id, kind) in tasks {
        let seed = TaskSeed {
            id: id.to_string(),
            kind,
            tool_name: BackgroundTaskToolName::Bash,
            tool_use_id: format!("tu-{id}"),
            command: "dev".to_string(),
            description: String::new(),
            workflow_name: None,
        };
        tracker.start(chat_id, seed, format!("/p/{id}"));
    }
    let h = Harness::new(cell(ProcessState::Working, None));
    *h.deps.emitter.tracker.lock().unwrap() = Some(tracker.clone());

    h.sink("c1").on_exit(Some(0));

    for (chat_id, id, _) in tasks {
        let expected = match chat_id {
            "c1" => BackgroundTaskStatus::Stopped,
            _ => BackgroundTaskStatus::Running,
        };
        assert_eq!(tracker.get(chat_id, id).unwrap().status, expected, "{id}");
    }
    assert!(tracker.list_live("c1").is_empty());
}

#[test]
fn a_message_flips_an_idle_chat_to_working_once() {
    let cell = cell(ProcessState::Idle, None);
    let h = Harness::new(cell.clone());
    let working = Some(Some(ProcessState::Working));
    for flips in [1, 0] {
        h.deps.clear_events();
        h.deps.store.updates.lock().unwrap().clear();
        let text = MessageContent::Leaf(LeafContent::Text {
            text: "drain-turn summary".to_string(),
            parent_tool_use_id: None,
        });
        h.sink("c1").on_message(vec![text], None);

        assert_eq!(cell.lock().unwrap().chat.process_state, working);
        let updates = h.deps.store.updates.lock().unwrap();
        let stored: Vec<_> = updates
            .iter()
            .filter_map(|(_, u)| u.process_state)
            .collect();
        assert_eq!(stored, vec![working.flatten(); flips]);
        let emitted: Vec<_> = h
            .deps
            .events()
            .into_iter()
            .filter_map(|event| match event {
                DaemonEvent::ChatUpdated { chat, .. } => Some(chat.process_state),
                _ => None,
            })
            .collect();
        assert_eq!(emitted, vec![working; flips]);
    }
}

/// A refusal can arrive before the requested Auto is stored, so the stored
/// mode is whatever it was and the event alone carries the mode in effect.
#[tokio::test]
async fn an_auto_refusal_keeps_the_stored_and_next_spawn_mode() {
    use crate::test_support::FakeSession;
    use mainframe_types::settings::{ExecutionMode, PermissionMode};

    for (stored, effective) in [
        (ExecutionMode::Auto, PermissionMode::Default),
        (ExecutionMode::Default, PermissionMode::AcceptEdits),
    ] {
        let session = FakeSession::with_activity(true, None);
        *session.effective_permission_mode.lock().unwrap() = Some(effective);
        let cell = cell(ProcessState::Working, None);
        cell.lock().unwrap().session = Some(session);
        cell.lock().unwrap().chat.permission_mode = Some(stored);
        let h = Harness::new(cell.clone());
        h.deps.store.insert(cell.lock().unwrap().chat.clone());
        h.sink("c1").on_effective_permission_mode(true);

        let chat = h.deps.store.chats.lock().unwrap()["c1"].clone();
        assert_eq!(chat.permission_mode, Some(stored));
        assert!(chat.effective_permission_mode.is_none());
        assert!(h.deps.store.updates.lock().unwrap().is_empty());
        assert!(h.deps.events().iter().any(|event| matches!(
            event,
            DaemonEvent::ChatUpdated { chat, .. }
                if chat.permission_mode == Some(stored)
                    && chat.effective_permission_mode == Some(effective)
        )));
        let messages = h.messages();
        let told = messages.lock().unwrap().get("c1").unwrap().iter().any(|message| {
            matches!(message.content.as_slice(), [MessageContent::Leaf(LeafContent::Text { text, .. })]
                if text == "Claude could not enable Auto. See the composer for the active mode.")
        });
        assert!(told);

        let next = FakeSession::with_activity(false, None);
        h.deps.set_session_to_return(next.clone());
        let mgr = crate::chat_manager::ChatManager::new(h.deps.clone());
        mgr.start_chat("c1").await;
        let options = next.spawn_options.lock().unwrap();
        assert_eq!(options.as_ref().unwrap().permission_mode, Some(stored));
    }
}
