use super::*;

#[test]
fn stop_hook_status_is_scoped_to_its_session_and_clears_from_the_transcript() {
    let (harness, _) = harness_with_surface(ProcessState::Working);
    let chat_id = "chat-surface";
    let old = harness.handler.build_sink(chat_id, Some("old".into()));
    let current = harness.handler.build_sink(chat_id, Some("current".into()));
    let messages = harness.messages();

    old.on_stop_hook_status(Some("Running Stop hook old…"));
    current.on_stop_hook_status(Some("Running Stop hook current…"));
    old.on_stop_hook_status(None);

    {
        let messages = messages.lock_recover();
        let rows = messages.get(chat_id).unwrap();
        assert_eq!(rows.len(), 1);
        assert!(matches!(
            rows[0].content.as_slice(),
            [MessageContent::Leaf(LeafContent::Text { text, .. })]
                if text == "Running Stop hook current…"
        ));
    }
    current.on_stop_hook_status(None);
    assert!(messages.lock_recover().get(chat_id).unwrap().is_empty());
}
