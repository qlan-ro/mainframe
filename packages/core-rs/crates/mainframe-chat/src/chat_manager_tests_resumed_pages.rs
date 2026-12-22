use super::*;

fn resumed(marker: Option<&str>) -> (SegmentLayout, Vec<Transcript>) {
    let (mut layout, mut sources) = several_switches();
    layout.segments.pop();
    layout.segments.last_mut().unwrap().closed_at = None;
    layout.natives[0].adapter_id = "codex".into();
    let mut messages = turns("a", 0, 40, None);
    messages.extend(turns("a", 100, 8, marker));
    sources[0].messages = messages;
    sources[0].pages = true;
    (layout, sources)
}

#[tokio::test]
async fn returning_to_a_provider_reads_back_to_its_handoff_without_loading_the_whole_thread() {
    let (_, manager, sessions) = composed_manager(resumed(Some("s2")));
    let window = manager.adapter_first_window("c1", 4).await.unwrap();
    assert!(window.has_older);
    assert_eq!(reads(&sessions["b-1"]), 0);
    let native = &sessions["a-1"];
    assert_eq!(
        native
            .history_loads
            .as_ref()
            .unwrap()
            .load(Ordering::SeqCst),
        0
    );
    assert!(!native.pager.requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn paged_reentry_agrees_with_a_full_read_even_if_the_handoff_never_arrived() {
    for marker in [Some("s2"), None, Some("s1")] {
        let (deps, manager, _) = composed_manager(resumed(marker));
        let chat = deps.chats_get("c1").unwrap().unwrap();
        let layout = deps.segment_store().unwrap().layout("c1").unwrap();
        let all = compose(deps.as_ref(), &chat, &layout)
            .await
            .unwrap()
            .messages;
        let expected = deps.prepare_messages_for_client("c1", &all, None);
        for size in [4, 16, 23, 1000] {
            let window = manager.adapter_first_window("c1", size).await.unwrap();
            let start = expected.len() - window.messages.len();
            assert_eq!(window.messages, expected[start..]);
            assert_eq!(window.has_older, start > 0);
        }
    }
}
