use super::*;
use crate::chat_manager::HistoryRetry;

#[tokio::test]
async fn a_failed_segment_page_declines_and_full_history_loads_both_segments() {
    let (_, manager, sessions) = composed_manager(claude_then_codex());
    sessions["x-1"].pager.fail.store(true, Ordering::SeqCst);

    assert!(manager.adapter_window_candidate("c1").await);
    assert!(manager.adapter_first_window("c1", 4).await.is_none());
    assert_eq!(reads(&sessions["c-1"]), 0);

    manager.load_chat("c1").await;
    let full = manager.get_messages("c1").await;
    assert_eq!(full.len(), 21);
    assert_eq!(full[10].id, "segdiv-s1");
    assert_eq!(reads(&sessions["c-1"]), 1);
    assert_eq!(reads(&sessions["x-1"]), 1);
}

#[tokio::test]
async fn a_window_marker_missing_its_leading_switch_triggers_a_resync() {
    let (deps, manager, _) = composed_manager(claude_then_codex());
    deps.adapters.real_display.store(true, Ordering::SeqCst);
    let surface = Arc::new(Resyncs::default());
    let manager = manager.with_chat_surface(surface.clone());
    let window = manager
        .adapter_first_window_by("c1", 2, &|m| TurnIndex::new(m).count() >= 5)
        .await
        .unwrap();
    assert_eq!(window.messages[0].id, "segdiv-s1");
    manager.shared.history_cache.mark_window(
        "c1",
        crate::window_marker::fingerprint(&window.messages[1..]),
    );

    manager.load_chat("c1").await;
    assert_eq!(surface.0.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn the_full_compose_after_a_composed_window_holds_it_without_a_resync() {
    for fixture in [
        claude_then_codex as fn() -> _,
        codex_then_claude,
        several_switches,
    ] {
        let (deps, _, _) = composed_manager(fixture());
        deps.adapters.real_display.store(true, Ordering::SeqCst);
        let surface = Arc::new(Resyncs::default());
        let manager = ChatManager::new(deps.clone()).with_chat_surface(surface.clone());

        let window = manager.adapter_first_window("c1", 7).await.unwrap();
        manager.load_chat("c1").await;

        let full = manager.get_messages("c1").await;
        let display = deps.prepare_messages_for_client("c1", &full, None);
        let tail = &display[display.len() - window.messages.len()..];
        assert_eq!(window.messages, tail);
        assert_eq!(surface.0.load(Ordering::SeqCst), 0);
    }
}

#[tokio::test]
async fn a_composed_chat_on_one_native_session_keeps_the_full_restore() {
    let mut fixture = several_switches();
    fixture
        .0
        .segments
        .retain(|s| s.native_session_ref == "ns_a");
    fixture.0.segments.last_mut().unwrap().closed_at = None;
    let (_, manager, _) = composed_manager(fixture);

    assert!(!manager.adapter_window_candidate("c1").await);
}

#[tokio::test]
async fn an_older_codex_failure_keeps_the_active_claude_history() {
    let (_, manager, sessions) = composed_manager(codex_then_claude());
    sessions["x-1"]
        .history_fails
        .as_ref()
        .unwrap()
        .store(true, Ordering::SeqCst);
    let history = manager.get_messages("c1").await;
    assert_eq!(history.len(), 10);
    assert_eq!(history[0].id, "segment-load-error-s0");
    assert_eq!(history[1].id, "segdiv-s1");
    assert_eq!(reads(&sessions["c-1"]), 1);

    sessions["x-1"]
        .history_fails
        .as_ref()
        .unwrap()
        .store(false, Ordering::SeqCst);
    let replay = HistoryRetry::Segment("s0".into())
        .scope(manager.get_resume_snapshot("c1"))
        .await;
    assert_eq!(replay.messages.len(), 19);
    assert_eq!(reads(&sessions["c-1"]), 1);
    assert_eq!(reads(&sessions["x-1"]), 2);
}

#[tokio::test(start_paused = true)]
async fn concurrent_cold_reads_share_a_failed_history_load() {
    let gate = Arc::new((tokio::sync::Notify::new(), tokio::sync::Notify::new()));
    let (_, manager, sessions) =
        composed_manager_with_gate(claude_then_codex(), Some(gate.clone()));
    sessions["x-1"]
        .history_fails
        .as_ref()
        .unwrap()
        .store(true, Ordering::SeqCst);

    let open = || manager.try_read_resume_snapshot("c1", |_, _, _| ());
    let mut first = std::pin::pin!(open());
    let mut second = std::pin::pin!(open());
    let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
    use std::future::Future as _;
    assert!(first.as_mut().poll(&mut cx).is_pending());
    assert_eq!(reads(&sessions["x-1"]), 1);
    assert!(second.as_mut().poll(&mut cx).is_pending());

    gate.1.notify_one();
    let first = first.await;
    tokio::time::advance(std::time::Duration::from_millis(260)).await;
    let second = tokio::time::timeout(std::time::Duration::from_secs(1), second)
        .await
        .unwrap();
    assert_eq!(
        first.err().unwrap().0.to_string(),
        "fixture history failure"
    );
    assert_eq!(
        second.err().unwrap().0.to_string(),
        "fixture history failure"
    );
    assert_eq!(reads(&sessions["x-1"]), 1);
}

#[tokio::test]
async fn retrying_one_failed_segment_leaves_the_other_untouched() {
    let mut fixture = several_switches();
    fixture.0.natives[0].adapter_id = "codex".into();
    let (_, manager, sessions) = composed_manager(fixture);
    let fails = |id| sessions[id].history_fails.as_ref().unwrap();
    fails("a-1").store(true, Ordering::SeqCst);
    fails("b-1").store(true, Ordering::SeqCst);
    let history = manager.get_messages("c1").await;
    assert!(history.iter().any(|m| m.id == "segment-load-error-s1"));
    assert!(history.iter().any(|m| m.id == "segment-load-error-s0"));

    fails("b-1").store(false, Ordering::SeqCst);
    HistoryRetry::Segment("s1".into())
        .scope(manager.get_resume_snapshot("c1"))
        .await;
    let history = manager.get_messages("c1").await;
    assert!(!history.iter().any(|m| m.id == "segment-load-error-s1"));
    assert!(history.iter().any(|m| m.id == "segment-load-error-s0"));
    assert_eq!(reads(&sessions["a-1"]), 1);
    assert_eq!(reads(&sessions["b-1"]), 2);
}

/// A user message the provider recorded for the steered input `in-1`.
fn steered_input() -> ChatMessage {
    let mut message = text("q-steer", ChatMessageType::User, "steered".into(), 59);
    message.metadata = Some(HashMap::from([(
        "providerInputUuid".to_owned(),
        serde_json::json!("in-1"),
    )]));
    message
}

/// A steer's receipt in a composed chat is read from every provider session
/// it uses. One that cannot be read is an error, never proof the provider
/// did not get the input (that would send the result a second time).
#[tokio::test]
async fn a_composed_steer_receipt_fails_when_its_provider_session_is_unreadable() {
    let cases = [
        (claude_then_codex as fn() -> _, "c-1"),
        (claude_then_codex, "x-1"),
        (codex_then_claude, "x-1"),
        (codex_then_claude, "c-1"),
    ];
    for (fixture, holder) in cases {
        let (layout, mut transcripts) = fixture();
        for transcript in &mut transcripts {
            if transcript.provider_id == holder {
                transcript.messages.push(steered_input());
            }
        }
        let (_, manager, sessions) = composed_manager((layout, transcripts));
        let found = manager.provider_received_input("c1", "in-1", "").await;
        assert!(matches!(found, Ok(true)), "{holder}: {found:?}");

        let fails = sessions[holder].history_fails.as_ref().unwrap();
        fails.store(true, Ordering::SeqCst);
        let unreadable = manager.provider_received_input("c1", "in-1", "").await;
        assert!(unreadable.is_err(), "{holder}: {unreadable:?}");
    }
}

#[tokio::test]
async fn a_switched_no_project_chat_reloads_both_transcripts_from_its_scratch_dir() {
    let (deps, _, sessions) = composed_manager(claude_then_codex());
    *deps.paths.project_path.lock().unwrap() = None;
    let mut chat = deps.chats_get("c1").unwrap().unwrap();
    chat.project_id = mainframe_types::chat::NO_PROJECT_ID.into();
    chat.no_project = true;
    chat.scratch_path = Some("/isolated/scratch/c1".into());
    deps.store.insert(chat);

    let window = ChatManager::new(deps.clone())
        .adapter_first_window("c1", 7)
        .await
        .expect("the window reads the newest segments");
    assert!(window.messages.iter().any(|m| m.id.starts_with('x')));

    let manager = ChatManager::new(deps.clone());
    manager.load_chat("c1").await;
    let full = manager.get_messages("c1").await;
    assert_eq!(full.len(), 21);
    assert_eq!(full[10].id, "segdiv-s1");
    assert_eq!(reads(&sessions["c-1"]), 1);
    let created = deps.adapters.created_sessions.lock().unwrap();
    assert!(
        created
            .iter()
            .all(|o| o.project_path == "/isolated/scratch/c1")
    );
}

#[path = "chat_manager_tests_composed_pins.rs"]
mod pins;
