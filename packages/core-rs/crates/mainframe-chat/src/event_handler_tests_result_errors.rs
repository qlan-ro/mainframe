fn held_queue_harness() -> Harness {
    let active = cell(ProcessState::Working, None);
    active.lock_recover().session =
        Some(Arc::new(crate::test_support::FakeSession::spawned()));
    let queued = QueuedMessageRef {
        attempt: None,
        delivery: None,
        pause_reason: None,
        held_by_work: None,
        message_id: "q".to_string(),
        chat_id: "c1".to_string(),
        uuid: "u1".to_string(),
        content: "q".to_string(),
        attachment_ids: None,
        timestamp: String::new(),
        steered: None,
    };
    let messages = Arc::new(Mutex::new(MessageCache::new()));
    Harness::with_queue(active, vec![queued], messages)
}

fn last_error_text(h: &Harness) -> Option<String> {
    let cache = h.messages();
    let cache = cache.lock_recover();
    cache.get("c1")?.iter().rev().find_map(|message| {
        message.content.iter().find_map(|node| match node {
            MessageContent::Node(MessageContentNode::Error { message, .. }) => {
                Some(message.clone())
            }
            _ => None,
        })
    })
}

fn failed_turn(h: &Harness, detail: Option<&str>) -> (Option<String>, Option<String>) {
    let mut failed = result("success", Some(true));
    failed.result = detail.map(str::to_owned);
    h.sink("c1").on_result(failed);
    let pause = h.shared.queued_for_chat("c1")[0].pause_reason.clone();
    (last_error_text(h), pause)
}

#[test]
fn long_result_error_keeps_full_message_and_caps_pause_reason() {
    let h = held_queue_harness();
    let reason = "Auto mode could not check some actions Claude tried, so they did not run: Bash. To run them, try again or use another permission mode. [auto_mode_unchecked]";
    let (message, pause) = failed_turn(&h, Some(reason));
    assert_eq!(message.as_deref(), Some(reason));
    assert_eq!(
        pause.as_deref(),
        Some("Auto mode could not check some actions Claude tried, so…")
    );
}

#[test]
fn short_result_error_is_the_pause_reason_unchanged() {
    let h = held_queue_harness();
    let reason = "API Error: 529 overloaded";
    let (message, pause) = failed_turn(&h, Some(reason));
    assert_eq!(message.as_deref(), Some(reason));
    assert_eq!(pause.as_deref(), Some(reason));
}

#[test]
fn unbroken_long_result_error_is_cut_on_a_char_boundary() {
    let h = held_queue_harness();
    let reason = "é".repeat(80);
    let (_, pause) = failed_turn(&h, Some(&reason));
    assert_eq!(pause, Some(format!("{}…", "é".repeat(59))));
}

#[test]
fn multi_line_result_error_pauses_with_its_headline() {
    let h = held_queue_harness();
    let (message, pause) = failed_turn(&h, Some("last\n\n- first\n- last"));
    assert_eq!(message.as_deref(), Some("last\n\n- first\n- last"));
    assert_eq!(pause.as_deref(), Some("last"));
}

#[test]
fn result_error_without_detail_keeps_the_generic_reason() {
    let h = held_queue_harness();
    let (message, pause) = failed_turn(&h, None);
    assert_eq!(message.as_deref(), Some("Session ended unexpectedly"));
    assert_eq!(pause.as_deref(), Some("Error: Turn failed"));
}
