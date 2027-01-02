#[test]
fn the_completed_session_carries_the_last_answer() {
    let h = Harness::new(cell(ProcessState::Working, None));
    let sink = h.sink("c1");
    for text in ["Starting", "All checks passed"] {
        let leaf = LeafContent::Text {
            text: text.into(),
            parent_tool_use_id: None,
        };
        sink.on_message(vec![MessageContent::Leaf(leaf)], None);
    }
    sink.on_result(result("success", Some(false)));
    assert!(h.deps.events().iter().any(|event| matches!(event,
        DaemonEvent::ChatUpdated { chat, .. } if chat.last_answer.as_deref() == Some("All checks passed")
    )));
}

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

    h.sink("c1").on_result(result("success", Some(false)));

    assert!(h.deps.get_pending_fork("c1").unwrap().is_none());
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(10),
        std::time::Duration::from_millis(5),
        async || !std::path::Path::new(&snapshot_dir).exists(),
    )
    .await
    .expect("the snapshot directory is removed");
}

#[test]
fn a_result_reports_the_turn_duration_only_when_its_start_was_stamped() {
    for elapsed in [Some(1500), None] {
        let started_at = elapsed.map(|ms| now_ms() - ms);
        let h = Harness::new(cell(ProcessState::Working, started_at));
        h.sink("c1").on_result(result("success", None));

        let messages = h.messages();
        let cache = messages.lock().unwrap();
        let durations: Vec<_> = cache
            .get("c1")
            .into_iter()
            .flatten()
            .filter(|message| message.r#type == ChatMessageType::System)
            .filter_map(|message| message.metadata.as_ref()?.get("turnDurationMs")?.as_i64())
            .collect();
        assert_eq!(durations.len(), usize::from(elapsed.is_some()));
        assert!(
            durations.iter().all(|ms| (1500..1700).contains(ms)),
            "turnDurationMs was {durations:?}"
        );
    }
}

/// The CLI reports a limit as an assistant text too: the display folds the
/// two, while the raw history keeps the error for an idle waiter.
#[test]
fn a_usage_limit_ends_the_turn_in_error_and_keeps_its_evidence() {
    use mainframe_types::display::DisplayMessageType;
    for (subtype, said, shown) in [
        ("success", false, DisplayMessageType::Error),
        ("error_during_execution", false, DisplayMessageType::Error),
        (
            "error_during_execution",
            true,
            DisplayMessageType::Assistant,
        ),
    ] {
        let case = format!("{subtype}, said: {said}");
        let active = cell(ProcessState::Working, None);
        let h = Harness::new(active.clone());
        let sink = h.sink("c1");
        if said {
            let text = LeafContent::Text {
                text: "Usage limit reached".into(),
                parent_tool_use_id: None,
            };
            sink.on_message(vec![MessageContent::Leaf(text)], None);
        }
        let mut limit = result(subtype, Some(true));
        limit.result = Some("Usage limit reached".into());
        sink.on_result(limit);

        let state = active.lock().unwrap().chat.process_state;
        assert_eq!(state, Some(Some(ProcessState::Idle)), "{case}");
        let errored = h.deps.events().iter().any(|event| {
            let error = Some(ChatUpdatedReason::Error);
            matches!(event, DaemonEvent::ChatUpdated { reason, chat }
                if *reason == error && chat.failed_at.is_some()
                    && chat.failure_reason.as_deref() == Some("Usage limit reached"))
        });
        assert!(errored, "{case}");
        let messages = h.messages();
        let cache = messages.lock().unwrap();
        let history = cache.get("c1").unwrap();
        let last = history
            .iter()
            .rfind(|m| m.r#type != ChatMessageType::System);
        assert_eq!(last.unwrap().r#type, ChatMessageType::Error, "{case}");
        let display =
            mainframe_display::display_pipeline::prepare_messages_for_client(history, None);
        let types: Vec<_> = display.iter().map(|m| m.r#type).collect();
        assert_eq!(types, [shown], "{case}");
    }
}

#[test]
fn a_failure_keeps_its_reason_until_the_next_turn() {
    let active = cell(ProcessState::Working, None);
    let h = Harness::new(active.clone());
    let sink = h.sink("c1");
    let reason = || active.lock().unwrap().chat.failure_reason.clone();
    let stored = || {
        let updates = h.deps.store.updates.lock().unwrap();
        updates
            .iter()
            .rev()
            .find_map(|(_, patch)| patch.failure_reason.clone())
    };
    let mut failed = result("success", Some(true));
    failed.result = Some("Can't reach OpenAI.\n\nOpenAI: raw text".into());
    sink.on_result(failed);
    let expected = Some("Can't reach OpenAI.".to_owned());
    assert_eq!((reason(), stored()), (expected.clone(), Some(expected)));

    let leaf = LeafContent::Text {
        text: "Working again".into(),
        parent_tool_use_id: None,
    };
    sink.on_message(vec![MessageContent::Leaf(leaf)], None);
    assert_eq!((reason(), stored()), (None, Some(None)));

    sink.on_exit(Some(137));
    let expected = Some("The provider process exited before the turn finished.".to_owned());
    assert_eq!((reason(), stored()), (expected.clone(), Some(expected)));
}

#[test]
fn a_temporary_chat_stores_no_failure_text() {
    let active = cell(ProcessState::Working, None);
    active.lock().unwrap().chat.temporary = true;
    let h = Harness::new(active.clone());
    h.sink("c1").on_result(result("success", Some(true)));
    let chat = active.lock().unwrap().chat.clone();
    assert!(chat.failed_at.is_some());
    assert_eq!(chat.failure_reason, None);
}

/// Chats whose agent waits for an approval of a stored credential.
struct AsksFor(Mutex<HashSet<String>>);

impl CredentialWaits for AsksFor {
    fn waiting_chats(&self) -> HashSet<String> {
        self.0.lock().unwrap().clone()
    }
    fn chats_to_approve(&self) -> HashSet<String> {
        self.waiting_chats()
    }
    fn env_keys_of(&self, _: &str) -> Vec<String> {
        Vec::new()
    }
    fn withdraw_env_keys(&self, _: &str, _: &[String]) {}
    fn withdraw_approvals(&self, chat_id: &str) {
        self.0.lock().unwrap().remove(chat_id);
    }
    fn withdraw_chat(&self, chat_id: &str) {
        self.withdraw_approvals(chat_id);
    }
}

#[test]
fn an_exit_reports_a_failed_turn_only_when_nobody_asked_for_it() {
    use mainframe_types::chat::DisplayStatus::{Idle, Waiting};
    let failed = Some(ChatUpdatedReason::Error);
    for (case, session, expected_exit, state, updates) in [
        ("killed", None, None, Some(None), vec![(failed, Some(Idle))]),
        (
            "detached",
            Some("old"),
            None,
            Some(None),
            vec![(None, Some(Waiting))],
        ),
        (
            "archived",
            Some("old"),
            Some(("old".to_string(), false)),
            Some(None),
            vec![(Some(ChatUpdatedReason::Interrupted), Some(Idle))],
        ),
        (
            "plan restart",
            Some("plan"),
            Some(("plan".to_string(), true)),
            Some(Some(ProcessState::Working)),
            vec![],
        ),
    ] {
        let active = cell(ProcessState::Working, None);
        active.lock().unwrap().expected_exit = expected_exit;
        let h = Harness::new(active.clone());
        // Stopping a chat withdraws its requests before it ends the process.
        let asking = (case != "archived").then(|| "c1".to_string());
        let asks = Arc::new(AsksFor(Mutex::new(asking.into_iter().collect())));
        assert!(h.shared.credential_waits.set(asks.clone()).is_ok());
        *h.deps.push.session_error.lock().unwrap() = true;
        let sink = h.handler.build_sink("c1", session.map(str::to_string));
        sink.on_permission(mainframe_types::adapter::ControlRequest {
            request_id: "approval".into(),
            tool_name: "Bash".into(),
            tool_use_id: "tool".into(),
            input: Default::default(),
            suggestions: Vec::new(),
            decision_reason: None,
            options: None,
        });
        assert!(h.permissions().lock().unwrap().has_pending("c1"), "{case}");
        h.deps.clear_events();

        sink.on_exit(Some(137));

        assert_eq!(active.lock().unwrap().chat.process_state, state, "{case}");
        let pending = h.permissions().lock().unwrap().has_pending("c1");
        assert_eq!(pending, case == "detached", "{case}");
        let none_wait = ["killed", "archived"].contains(&case);
        assert_eq!(asks.waiting_chats().is_empty(), none_wait, "{case}");
        let updated: Vec<_> = h
            .deps
            .events()
            .into_iter()
            .filter_map(|event| match event {
                DaemonEvent::ChatUpdated { chat, reason } => Some((reason, chat.display_status)),
                _ => None,
            })
            .collect();
        assert_eq!(updated, updates, "{case}");
        let pushes = h.deps.push.pushes();
        let alerts = pushes.iter().filter(|push| push.push_type == "error");
        assert_eq!(alerts.count(), usize::from(case == "killed"), "{case}");
    }
}

#[test]
fn the_phone_hears_of_an_automations_agent_only_once_no_step_waits_for_it() {
    for (subtype, failed, push) in [
        ("success", false, "task_complete"),
        ("error_during_execution", true, "error"),
    ] {
        for in_step in [true, false] {
            let h = Harness::new(cell(ProcessState::Working, None));
            *h.deps.push.task_complete.lock().unwrap() = true;
            *h.deps.push.session_error.lock().unwrap() = true;
            if in_step {
                h.shared.automation_steps.insert("c1".into(), ());
            }
            h.sink("c1").on_result(result(subtype, Some(failed)));
            let pushes = h.deps.push.pushes().into_iter();
            let told: Vec<_> = pushes.map(|push| push.push_type).collect();
            let expected: &[&str] = if in_step { &[] } else { &[push] };
            assert_eq!(told, expected, "{subtype}, in a step: {in_step}");
        }
    }
}
