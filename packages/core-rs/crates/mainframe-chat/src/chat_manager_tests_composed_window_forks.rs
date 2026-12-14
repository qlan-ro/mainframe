use super::*;

#[tokio::test]
async fn first_window_starts_at_the_copied_fork_marker() {
    let (mut layout, mut transcripts) = codex_then_claude();
    layout.segments[1].id = "fork-target".into();
    let mut full_copy = turns("prefix", 10, 3, None);
    full_copy.extend(turns("fork", 100, 1, Some("s1")));
    transcripts[1].messages = full_copy;
    let (_, manager, _) = composed_manager((layout, transcripts));
    let window = manager
        .adapter_first_window_by("c1", 10, &|_| false)
        .await
        .unwrap();
    assert!(window.messages.iter().any(|message| message.id == "x0"));
    assert!(
        window
            .messages
            .iter()
            .any(|message| message.id == "fork100")
    );
    assert!(
        !window
            .messages
            .iter()
            .any(|message| message.id.starts_with("prefix"))
    );
}

#[tokio::test]
async fn first_window_keeps_markerless_fork_turns_without_reading_older_segments() {
    let (mut layout, mut transcripts) = codex_then_claude();
    layout.segments[1].id = "fork-target".into();
    let mut compacted = vec![text(
        "summary",
        ChatMessageType::Assistant,
        "We planned a garden.".into(),
        99,
    )];
    compacted.extend(turns("fork", 100, 2, None));
    transcripts[1].messages = compacted;
    let (_, manager, sessions) = composed_manager((layout, transcripts));
    let window = manager
        .adapter_first_window_by("c1", 10, &|messages| {
            messages.iter().any(|message| message.id == "summary")
        })
        .await
        .unwrap();
    assert!(window.has_older);
    assert_eq!(window.messages.last().unwrap().id, "fork103");
    assert_eq!(reads(&sessions["x-1"]), 0);
}
