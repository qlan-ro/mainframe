// ── a session an agent started, without the two-hour wait ─────────────────

struct OnScreen;

impl crate::chat_viewers::ChatViewers for OnScreen {
    fn is_viewed(&self, _chat_id: &str) -> bool {
        true
    }
}

/// "c1" as another session's agent left it a moment ago: its turn is over, its
/// result is out and its process still runs.
fn finished_agent_session(adapter: &str) -> Chat {
    let mut chat = test_chat("c1");
    chat.adapter_id = adapter.into();
    chat.vendor_session_id = Some("sess-1".into());
    chat.orchestration.created_by_chat_id = Some("lead".into());
    chat
}

fn run_just_finished(deps: &Arc<FakeDeps>, chat: Chat) -> (ChatManager, Arc<FakeSession>) {
    let mgr = ChatManager::new(deps.clone());
    let has_clock = chat.adapter_id != "antigravity";
    let session = FakeSession::with_activity(true, has_clock.then(|| now_ms() - 1));
    seed_active(&mgr, "c1", chat, session.clone());
    (mgr, session)
}

/// The turn's messages, with a timer the agent set in it.
fn wakeup_in_an_hour() -> Vec<ChatMessage> {
    let now = mainframe_types::time::now_iso8601();
    let row = |kind: &str, block: serde_json::Value| -> ChatMessage {
        serde_json::from_value(serde_json::json!({"id": kind, "chatId": "c1", "type": kind,
            "timestamp": now, "content": [block]}))
        .unwrap()
    };
    let call = serde_json::json!({"type": "tool_use", "id": "w", "name": "ScheduleWakeup",
        "input": {"delaySeconds": 3600, "prompt": "Check the build"}});
    let answer = serde_json::json!({"type": "tool_result", "toolUseId": "w", "content": "ok",
        "isError": false});
    vec![row("assistant", call), row("tool_result", answer)]
}

fn background_command() -> mainframe_types::background_task::BackgroundTask {
    serde_json::from_value(serde_json::json!({"id": "b1", "kind": "bash", "toolName": "Bash",
        "toolUseId": "use-b1", "command": "pnpm test", "description": "Tests", "startedAt": 1,
        "status": "running"}))
    .unwrap()
}

#[tokio::test]
async fn an_agents_session_is_released_on_the_next_pass_once_nobody_needs_it() {
    type Case = (&'static str, bool, fn(&mut Chat), fn(&FakeDeps, &ChatManager));
    let cases: [Case; 13] = [
        ("finished, its result out", true, |_| {}, |_, _| {}),
        ("its result is not out", false, |c| c.orchestration.owes_result = true, |_, _| {}),
        ("a person started it", false, |c| c.orchestration.created_by_chat_id = None, |_, _| {}),
        ("the person wrote in it", false, |c| c.last_written_at = Some("2026-12-31".into()), |_, _| {}),
        ("the person has it open", false, |_| {}, |_, m| m.attach_viewers(Arc::new(OnScreen))),
        ("its turn failed", false, |c| c.failed_at = Some("2026-12-31".into()), |_, _| {}),
        ("its adapter has no activity clock", false, |c| c.adapter_id = "antigravity".into(), |_, _| {}),
        ("a temporary chat", false, |c| c.temporary = true, |_, _| {}),
        ("a turn runs", false, |c| c.process_state = Some(Some(ProcessState::Working)), |_, _| {}),
        ("its own sub-agent works", false, |c| c.orchestration.active_child_ids = vec!["kid".into()], |_, _| {}),
        ("a permission is pending", false, |_| {}, |_, m| enqueue_pending_permission(m)),
        ("a background command runs", false, |_| {}, |d, _| {
            *d.emitter.live_tasks.lock().unwrap() = vec![background_command()];
        }),
        ("a timer is set", false, |_| {}, |_, m| {
            m.shared.messages.lock().unwrap().set("c1", wakeup_in_an_hour());
        }),
    ];
    for adapter in ["claude", "codex"] {
        for (case, released, describe, and) in cases {
            let mut chat = finished_agent_session(adapter);
            describe(&mut chat);
            let deps = FakeDeps::with_chats(vec![chat.clone()]);
            let (mgr, session) = run_just_finished(&deps, chat);
            and(&deps, &mgr);

            mgr.scan_idle_sessions().await;

            assert_eq!(session.kills(), usize::from(released), "{adapter}: {case}");
            assert_eq!(offloaded_events(&deps).len(), usize::from(released), "{adapter}: {case}");
        }
    }
}

#[tokio::test]
async fn a_message_after_the_release_starts_the_agents_session_again_with_its_history() {
    let chat = finished_agent_session("claude");
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    *deps.adapters.history.lock().unwrap() = Some(vec![history_message("m1")]);
    deps.set_spawn_ok(true);
    let (mgr, session) = run_just_finished(&deps, chat);
    mgr.scan_idle_sessions().await;
    assert_eq!(session.kills(), 1);

    mgr.send_message("c1", "one more thing", None, None)
        .await
        .unwrap();

    let resumed = deps.created_sessions().pop().unwrap();
    assert_eq!(resumed.chat_id.as_deref(), Some("sess-1"));
    let shown = mgr.get_messages("c1").await;
    assert_eq!((shown.len(), shown[0].id.as_str()), (2, "m1"));
}
