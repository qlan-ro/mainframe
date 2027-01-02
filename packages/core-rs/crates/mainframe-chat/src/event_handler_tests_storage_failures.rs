#[derive(Default)]
struct StorageSurface(Mutex<Vec<ChatSurfaceEvent>>);

impl ChatSurface for StorageSurface {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        self.0.lock().unwrap().push(event);
    }
}

fn failing_harness() -> (Harness, Arc<Mutex<ActiveChat>>, Arc<StorageSurface>) {
    let cell = cell(ProcessState::Working, Some(now_ms() - 100));
    let h = Harness::new(cell.clone());
    *h.deps.store.write_failure.lock().unwrap() = Some("private sqlite error".into());
    let surface = Arc::new(StorageSurface::default());
    h.handler.set_chat_surface(surface.clone());
    (h, cell, surface)
}

fn assert_storage_events(events: &[DaemonEvent], expected: &[&str]) {
    let tags: Vec<_> = events
        .iter()
        .map(|event| serde_json::to_value(event).unwrap()["type"].clone())
        .collect();
    assert_eq!(tags, expected);
    assert!(
        matches!(&events[0], DaemonEvent::Error { chat_id: Some(id), error }
            if id == "c1" && error == "Mainframe couldn’t save or read this session")
    );
}

#[test]
fn a_failed_write_still_finishes_the_turn() {
    for (case, last_event, state, cost, reason, stop) in [
        (
            "result",
            "chat.notification",
            Some(ProcessState::Idle),
            1.25,
            ChatUpdatedReason::Completed,
            TurnStopReason::Completed,
        ),
        (
            "exit",
            "process.stopped",
            None,
            0.0,
            ChatUpdatedReason::Error,
            TurnStopReason::Error,
        ),
    ] {
        let (h, cell, surface) = failing_harness();
        *h.deps.push.task_complete.lock().unwrap() = true;
        if case == "result" {
            cell.lock().unwrap().chat.adapter_id = "codex".into();
            let mut result = result("success", Some(false));
            result.total_cost_usd = Some(cost);
            h.sink("c1").on_result(result);
            assert!(cell.lock().unwrap().turn_started_at.is_none());
        } else {
            h.sink("c1").on_exit(Some(1));
        }
        let events = h.deps.events();
        assert_storage_events(&events, &["error", "chat.updated", last_event]);
        assert!(
            matches!(&events[1], DaemonEvent::ChatUpdated { reason: Some(r), .. } if *r == reason),
            "{case}"
        );
        let chat = cell.lock().unwrap().chat.clone();
        assert_eq!(chat.process_state, Some(state), "{case}");
        assert_eq!(chat.total_cost, cost, "{case}");
        let finished = surface.0.lock().unwrap().iter().any(|event| {
            matches!(event, ChatSurfaceEvent::TurnFinished { stop_reason, .. }
                if *stop_reason == stop)
        });
        assert!(finished, "{case}");
    }
}

#[test]
fn failed_metadata_writes_preserve_live_updates_and_rate_limit_errors() {
    let (h, cell, surface) = failing_harness();
    let sink = h.sink("c1");
    sink.on_init("native-session");
    sink.on_todo_update(Vec::new());
    sink.on_context_usage(ContextUsage {
        percentage: 42.0,
        total_tokens: 420,
        max_tokens: 1000,
        ..Default::default()
    });
    let chat = cell.lock().unwrap().chat.clone();
    assert_eq!(chat.vendor_session_id.as_deref(), Some("native-session"));
    assert_eq!(chat.todos, Some(Vec::new()));
    assert_eq!(chat.last_context_total_tokens, Some(420));
    assert_storage_events(
        &h.deps.events(),
        &["error", "process.ready", "chat.updated"],
    );
    let surface = surface.0.lock().unwrap();
    assert!(surface.iter().any(|e| matches!(e,
        ChatSurfaceEvent::TodosChanged { chat_id, todos } if chat_id == "c1" && todos.is_empty())));
    assert!(surface.iter().any(|e| matches!(e,
        ChatSurfaceEvent::Usage { usage, .. } if usage.total_tokens == 420)));
}

fn tool_result(id: &str, is_error: bool) -> MessageContent {
    serde_json::from_value(serde_json::json!({
        "type": "tool_result", "toolUseId": id, "content": "", "isError": is_error
    }))
    .unwrap()
}

#[test]
fn a_refused_plan_mode_is_not_shown_as_on() {
    let (h, cell, _) = failing_harness();
    let tool = serde_json::json!({
        "type": "tool_use", "id": "tool-1", "name": "EnterPlanMode", "input": {}
    });
    let sink = h.sink("c1");
    sink.on_message(vec![serde_json::from_value(tool).unwrap()], None);
    assert_ne!(cell.lock().unwrap().chat.plan_mode, Some(true));
    sink.on_tool_result(vec![tool_result("tool-1", true)], None);
    assert_ne!(cell.lock().unwrap().chat.plan_mode, Some(true));
}

#[test]
fn failed_message_state_writes_emit_working_and_plan_mode() {
    let (h, cell, _) = failing_harness();
    cell.lock().unwrap().chat.process_state = Some(Some(ProcessState::Idle));
    let tool: MessageContent = serde_json::from_value(serde_json::json!({
        "type": "tool_use", "id": "tool-1", "name": "EnterPlanMode", "input": {}
    }))
    .unwrap();
    let sink = h.sink("c1");
    sink.on_message(vec![tool], None);
    sink.on_tool_result(vec![tool_result("tool-1", false)], None);
    let events = h.deps.events();
    assert_storage_events(&events[..3], &["error", "chat.updated", "chat.updated"]);
    assert!(
        matches!(&events[1], DaemonEvent::ChatUpdated { chat, .. } if chat.process_state == Some(Some(ProcessState::Working)))
    );
    assert!(
        matches!(&events[2], DaemonEvent::ChatUpdated { chat, .. } if chat.plan_mode == Some(true))
    );
}

fn paid_turn(total: f64) -> SessionResult {
    let mut turn = result("success", Some(false));
    turn.total_cost_usd = Some(total);
    turn.context_tokens = Some(90);
    turn.usage = Some(mainframe_types::adapter::MessageUsage {
        input_tokens: Some(12),
        output_tokens: Some(6),
        cache_creation_input_tokens: None,
        cache_read_input_tokens: None,
    });
    turn
}

#[test]
fn failed_claude_write_finishes_without_publishing_uncommitted_usage() {
    let (h, cell, surface) = failing_harness();
    {
        let mut active = cell.lock().unwrap();
        active.chat.vendor_session_id = Some("native".into());
        active.chat.total_cost = 2.0;
        active.chat.total_tokens_input = 40;
        active.chat.last_context_tokens_input = 20;
    }
    *h.deps.push.task_complete.lock().unwrap() = true;
    h.sink("c1").on_result(paid_turn(7.0));

    let events = h.deps.events();
    assert_storage_events(&events, &["error", "chat.updated", "chat.notification"]);
    let DaemonEvent::ChatUpdated { chat, reason } = &events[1] else {
        panic!("missing completion")
    };
    assert_eq!(*reason, Some(ChatUpdatedReason::Completed));
    assert_eq!(chat.process_state, Some(Some(ProcessState::Idle)));
    assert_eq!(
        (
            chat.total_cost,
            chat.total_tokens_input,
            chat.total_tokens_output
        ),
        (2.0, 40, 0)
    );
    assert_eq!(chat.last_context_tokens_input, 20);
    assert!(
        matches!(&events[2], DaemonEvent::ChatNotification { body, .. }
        if body == "Session finished")
    );
    assert!(cell.lock().unwrap().turn_started_at.is_none());
    assert!(surface.0.lock().unwrap().iter().any(|event| matches!(
        event,
        ChatSurfaceEvent::TurnFinished {
            stop_reason: TurnStopReason::Completed,
            ..
        }
    )));
}

#[test]
fn superseded_sinks_cannot_rebind_charge_or_finish_the_current_turn() {
    let cell = cell(ProcessState::Working, Some(100));
    let h = Harness::new(cell.clone());
    let sink = h.handler.build_sink("c1", Some("previous".into()));
    cell.lock().unwrap().chat.vendor_session_id = Some("current".into());
    for session in [None, Some(crate::test_support::FakeSession::spawned())] {
        cell.lock().unwrap().session =
            session.map(|s| Arc::new(s) as Arc<dyn mainframe_adapter_api::AdapterSession>);
        sink.on_init("previous-native");
        sink.on_result(paid_turn(5.0));
        assert!(h.deps.events().is_empty());
        assert!(h.deps.store.updates.lock().unwrap().is_empty());
        let active = cell.lock().unwrap();
        assert_eq!(active.chat.process_state, Some(Some(ProcessState::Working)));
        assert_eq!(active.turn_started_at, Some(100));
        assert_eq!(active.chat.vendor_session_id.as_deref(), Some("current"));
    }
}

#[test]
fn unidentified_claude_keeps_usage_and_other_providers_add_equal_charges() {
    for (provider, id, expected) in [
        ("claude", None, 0.0),
        ("claude", Some(""), 0.0),
        ("codex", Some("native"), 5.0),
    ] {
        let cell = cell(ProcessState::Working, None);
        let h = Harness::new(cell.clone());
        cell.lock().unwrap().chat.adapter_id = provider.into();
        cell.lock().unwrap().chat.vendor_session_id = id.map(str::to_owned);
        let sink = h.sink("c1");
        sink.on_result(paid_turn(2.5));
        sink.on_result(paid_turn(2.5));
        let active = cell.lock().unwrap();
        assert_eq!(active.chat.total_cost, expected, "{provider}");
        assert_eq!(active.chat.total_tokens_input, 24);
        assert_eq!(active.chat.total_tokens_output, 12);
    }
}
