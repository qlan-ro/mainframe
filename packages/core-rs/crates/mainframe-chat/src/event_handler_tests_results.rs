#[tokio::test]
async fn on_result_retires_a_pending_fork_and_removes_its_snapshot_dir() {
    let snapshot = tempfile::tempdir().unwrap();
    let snapshot_dir = snapshot.path().to_string_lossy().into_owned();
    let h = Harness::new(cell(ProcessState::Working, None));
    h.deps.set_pending_fork(
        "c1",
        PendingForkState {
            fork_source: mainframe_types::adapter::ForkSource {
                source_session_id: "parent-session".to_string(),
                resume_path: Some(format!("{snapshot_dir}/parent-session.jsonl")),
                last_turn_id: None,
            },
            snapshot_dir: snapshot_dir.clone(),
            provisional_title: "Untitled (fork)".to_string(),
        },
    );
    let sink = h.sink("c1");

    sink.on_result(result("success", Some(false)));

    // The DB column clears synchronously, inside `on_result` itself.
    assert!(h.deps.get_pending_fork("c1").unwrap().is_none());

    // The directory removal is spawned fire-and-forget; poll for it rather
    // than assume a fixed delay.
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(10),
        std::time::Duration::from_millis(5),
        async || {
            if !std::path::Path::new(&snapshot_dir).exists() {
                return true;
            }
            false
        },
    )
    .await
    .expect("expected state before timeout");
    assert!(
        !std::path::Path::new(&snapshot_dir).exists(),
        "snapshot directory should have been removed"
    );
}

#[tokio::test]
async fn on_result_is_a_no_op_for_a_chat_with_no_pending_fork() {
    let h = Harness::new(cell(ProcessState::Working, None));
    let sink = h.sink("c1");

    sink.on_result(result("success", Some(false)));

    assert!(h.deps.get_pending_fork("c1").unwrap().is_none());
}

#[test]
fn emits_a_transient_system_message_carrying_turn_duration_ms() {
    let started_at = now_ms() - 1500;
    let h = Harness::new(cell_named(
        "chat-timing",
        ProcessState::Working,
        Some(started_at),
    ));
    let messages = h.messages();
    let sink = h.sink("chat-timing");

    sink.on_result(SessionResult {
        total_cost_usd: Some(0.01),
        usage: Some(MessageUsage {
            input_tokens: Some(10),
            output_tokens: Some(5),
            cache_creation_input_tokens: None,
            cache_read_input_tokens: None,
        }),
        context_tokens: None,
        subtype: None,
        result: None,
        is_error: None,
    });

    let cache = messages.lock().unwrap();
    let timing = cache
        .get("chat-timing")
        .into_iter()
        .flatten()
        .find_map(|message| {
            if message.r#type != ChatMessageType::System {
                return None;
            }
            message
                .metadata
                .as_ref()
                .and_then(|md| md.get("turnDurationMs"))
                .and_then(|v| v.as_i64())
        });
    // measured from turnStartedAt (now - 1500) → ~1500ms; allow slack for wall time.
    let ms = timing.expect("turn timing message");
    assert!((1500..1700).contains(&ms), "turnDurationMs was {ms}");
}

#[test]
fn does_not_emit_turn_timing_when_turn_started_at_was_never_stamped() {
    let h = Harness::new(cell_named("chat-timing", ProcessState::Working, None));
    let messages = h.messages();
    let sink = h.sink("chat-timing");

    sink.on_result(SessionResult {
        total_cost_usd: Some(0.0),
        usage: Some(MessageUsage {
            input_tokens: Some(0),
            output_tokens: Some(0),
            cache_creation_input_tokens: None,
            cache_read_input_tokens: None,
        }),
        context_tokens: None,
        subtype: None,
        result: None,
        is_error: None,
    });

    let cache = messages.lock().unwrap();
    let has_timing = cache
        .get("chat-timing")
        .into_iter()
        .flatten()
        .any(|message| {
            message.r#type == ChatMessageType::System
                && message
                    .metadata
                    .as_ref()
                    .and_then(|md| md.get("turnDurationMs"))
                    .is_some()
        });
    assert!(!has_timing);
}

#[test]
fn usage_limit_result_emits_error_and_leaves_chat_idle() {
    for subtype in ["success", "error_during_execution"] {
        assert_usage_limit_result(subtype);
    }
}

fn assert_usage_limit_result(subtype: &str) {
    let active = cell(ProcessState::Working, None);
    let h = Harness::new(active.clone());
    let mut limit = result(subtype, Some(true));
    limit.result = Some("Usage limit reached".into());
    h.sink("c1").on_result(limit);

    assert_eq!(
        active.lock().unwrap().chat.process_state,
        Some(Some(ProcessState::Idle))
    );
    assert!(h.deps.events().iter().any(|event| matches!(
        event,
        DaemonEvent::ChatUpdated {
            reason: Some(ChatUpdatedReason::Error),
            ..
        }
    )));
}

#[test]
fn detached_provider_exit_does_not_report_a_turn_failure() {
    let active = cell(ProcessState::Working, None);
    let h = Harness::new(active);
    h.handler
        .build_sink("c1", Some("detached".into()))
        .on_exit(Some(1));
    assert!(!h.deps.events().iter().any(|event| matches!(
        event,
        DaemonEvent::ChatUpdated {
            reason: Some(ChatUpdatedReason::Error),
            ..
        }
    )));
}

#[test]
fn plan_restart_exit_keeps_the_child_turn_open() {
    let active = cell(ProcessState::Working, None);
    active.lock_recover().expected_exit = Some(("plan-session".into(), true));
    let h = Harness::new(active.clone());
    h.handler
        .build_sink("c1", Some("plan-session".into()))
        .on_exit(Some(1));

    assert_eq!(
        active.lock_recover().chat.process_state,
        Some(Some(ProcessState::Working))
    );
    assert!(
        !h.deps
            .events()
            .iter()
            .any(|event| matches!(event, DaemonEvent::ChatUpdated { .. }))
    );
}

#[test]
fn killed_provider_clears_the_permission_before_the_chat_goes_idle() {
    let h = Harness::new(cell(ProcessState::Working, None));
    let sink = h.sink("c1");
    sink.on_permission(mainframe_types::adapter::ControlRequest {
        request_id: "approval".into(),
        tool_name: "Bash".into(),
        tool_use_id: "tool".into(),
        input: Default::default(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    });
    assert!(h.permissions().lock_recover().has_pending("c1"));

    sink.on_exit(Some(137));

    assert!(!h.permissions().lock_recover().has_pending("c1"));
    assert!(h.deps.events().iter().any(|event| matches!(
        event,
        DaemonEvent::ChatUpdated { chat, reason: Some(ChatUpdatedReason::Error) }
            if chat.display_status == Some(mainframe_types::chat::DisplayStatus::Idle)
    )));
}

#[test]
fn matching_assistant_text_retains_failure_evidence_for_an_idle_waiter() {
    let h = Harness::new(cell(ProcessState::Working, None));
    let sink = h.sink("c1");
    sink.on_message(
        vec![MessageContent::Leaf(LeafContent::Text {
            text: "Usage limit reached".into(),
            parent_tool_use_id: None,
        })],
        None,
    );
    let mut limit = result("error_during_execution", Some(true));
    limit.result = Some("Usage limit reached".into());
    sink.on_result(limit);

    let cache = h.messages();
    let cache = cache.lock_recover();
    let last = cache
        .get("c1")
        .unwrap()
        .iter()
        .rev()
        .find(|message| message.r#type != ChatMessageType::System)
        .unwrap();
    assert_eq!(last.r#type, ChatMessageType::Error);
    let display = mainframe_display::display_pipeline::prepare_messages_for_client(
        cache.get("c1").unwrap(),
        None,
    );
    assert_eq!(display.len(), 1);
    assert_eq!(
        display[0].r#type,
        mainframe_types::display::DisplayMessageType::Assistant
    );
}
