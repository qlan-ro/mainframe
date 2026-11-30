use super::*;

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
