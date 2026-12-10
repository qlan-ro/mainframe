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
            if id == "c1" && error == "Chat storage operation failed")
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
        breakdown: None,
    });
    let chat = cell.lock().unwrap().chat.clone();
    assert_eq!(chat.vendor_session_id.as_deref(), Some("native-session"));
    assert_eq!(chat.todos, Some(Vec::new()));
    assert_eq!(chat.last_context_total_tokens, Some(420));
    assert_storage_events(
        &h.deps.events(),
        &["error", "process.ready", "todos.updated", "chat.updated"],
    );
    assert!(surface.0.lock().unwrap().iter().any(|e| matches!(e,
        ChatSurfaceEvent::Usage { usage, .. } if usage.total_tokens == 420)));
}

#[test]
fn failed_message_state_writes_emit_working_and_plan_mode() {
    let (h, cell, _) = failing_harness();
    cell.lock().unwrap().chat.process_state = Some(Some(ProcessState::Idle));
    let tool: MessageContent = serde_json::from_value(serde_json::json!({
        "type": "tool_use", "id": "tool-1", "name": "EnterPlanMode", "input": {}
    }))
    .unwrap();
    h.sink("c1").on_message(vec![tool], None);
    let events = h.deps.events();
    assert_storage_events(&events[..3], &["error", "chat.updated", "chat.updated"]);
    assert!(
        matches!(&events[1], DaemonEvent::ChatUpdated { chat, .. } if chat.process_state == Some(Some(ProcessState::Working)))
    );
    assert!(
        matches!(&events[2], DaemonEvent::ChatUpdated { chat, .. } if chat.plan_mode == Some(true))
    );
}
