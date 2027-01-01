use super::presentation::apply_update;
use mainframe_types::transcript_presentation::*;

fn context(turn: &str, state: PresentationState) -> TranscriptPresentation {
    TranscriptPresentation {
        version: 1,
        provider: "test".into(),
        turn_id: turn.into(),
        parent_tool_use_id: None,
        phase: Some(PresentationPhase::Commentary),
        state,
        final_eligible: false,
        timing: None,
    }
}

#[test]
fn terminal_updates_match_exact_turn_and_parent_and_invalidation_is_monotonic() {
    let mut current = context("a", PresentationState::Running);
    apply_update(&mut current, &context("b", PresentationState::Completed));
    assert_eq!(current.state, PresentationState::Running);
    let mut child = context("a", PresentationState::Completed);
    child.parent_tool_use_id = Some("child".into());
    apply_update(&mut current, &child);
    assert_eq!(current.state, PresentationState::Running);
    apply_update(&mut current, &context("a", PresentationState::Invalid));
    apply_update(&mut current, &context("a", PresentationState::Completed));
    assert_eq!(current.state, PresentationState::Invalid);
}

use super::*;

fn handler() -> Arc<EventHandler> {
    tests::Harness::new(tests::cell(ProcessState::Working, None)).handler
}
fn text(value: &str) -> Vec<MessageContent> {
    vec![MessageContent::Leaf(LeafContent::Text {
        text: value.into(),
        parent_tool_use_id: None,
    })]
}
fn metadata(id: &str) -> Option<MessageMetadata> {
    Some(MessageMetadata {
        out_of_turn: false,
        hidden_prompt_event: None,
        ended_tasks: Vec::new(),
        turn_group: None,
        model: None,
        usage: None,
        vendor_id: Some(id.into()),
    })
}
fn stored(handler: &EventHandler, id: &str) -> TranscriptPresentation {
    let messages = handler.messages.lock().unwrap();
    let message = messages
        .get("c1")
        .unwrap()
        .iter()
        .find(|m| m.id == id)
        .unwrap();
    serde_json::from_value(message.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone())
        .unwrap()
}

#[test]
fn decorated_sink_updates_exact_sources_and_keeps_other_turns_and_phases() {
    let handler = handler();
    let sink = handler.build_sink("c1", Some("session".into()));
    for (id, turn) in [("work", "a"), ("final", "a"), ("other", "b")] {
        sink.on_message_with_presentation(
            text(id),
            metadata(id),
            context(turn, PresentationState::Running),
        );
    }
    let mut final_context = context("a", PresentationState::Completed);
    final_context.phase = Some(PresentationPhase::FinalAnswer);
    final_context.final_eligible = true;
    sink.on_presentation_update(PresentationUpdate {
        presentation: final_context,
        source_message_ids: Some(vec!["final".into()]),
    });
    assert_eq!(
        stored(&handler, "final").phase,
        Some(PresentationPhase::FinalAnswer)
    );
    assert_eq!(stored(&handler, "work").state, PresentationState::Running);
    sink.on_presentation_update(PresentationUpdate {
        presentation: context("a", PresentationState::Cancelled),
        source_message_ids: None,
    });
    assert_eq!(stored(&handler, "work").state, PresentationState::Cancelled);
    assert_eq!(
        stored(&handler, "final").phase,
        Some(PresentationPhase::FinalAnswer)
    );
    assert_eq!(stored(&handler, "other").state, PresentationState::Running);
}

#[test]
fn contextual_child_callbacks_cannot_replace_or_clear_the_parent_overlay() {
    let handler = handler();
    let sink = handler.build_sink("c1", Some("session".into()));
    sink.on_message_partial_with_presentation(
        "parent",
        text("🦀 partial"),
        None,
        context("a", PresentationState::Running),
    );
    let before = handler.display.overlays.message_for("c1").unwrap();
    let mut child = context("child", PresentationState::Running);
    child.parent_tool_use_id = Some("tool".into());
    sink.on_message_partial_with_presentation("child", text("child partial"), None, child.clone());
    sink.on_message_with_presentation(text("child complete"), metadata("child"), child);
    assert_eq!(handler.display.overlays.message_for("c1").unwrap(), before);
    sink.on_message_with_presentation(
        text("🦀 committed"),
        metadata("parent"),
        context("a", PresentationState::Running),
    );
    assert!(handler.display.overlays.message_for("c1").is_none());
    assert_eq!(stored(&handler, "parent").turn_id, "a");
}

#[test]
fn malformed_context_keeps_the_legacy_parent_partial_visible() {
    let handler = handler();
    let sink = handler.build_sink("c1", Some("session".into()));
    let mut invalid = context("a", PresentationState::Running);
    invalid.version = 9;
    sink.on_message_partial_with_presentation("id", text("Visible 🦀"), None, invalid);
    let overlay = handler.display.overlays.message_for("c1").unwrap();
    assert_eq!(overlay.content, text("Visible 🦀"));
    assert!(overlay.metadata.is_none());
}

#[test]
fn attributed_child_without_context_preserves_parent_until_parent_completion() {
    let handler = handler();
    let sink = handler.build_sink("c1", Some("session".into()));
    sink.on_message_partial("parent", text("parent partial"));
    let before = handler.display.overlays.message_for("c1").unwrap();
    let child = vec![MessageContent::Leaf(LeafContent::Text {
        text: "child complete".into(),
        parent_tool_use_id: Some("tool".into()),
    })];
    sink.on_message(child.clone(), metadata("child"));
    assert_eq!(handler.display.overlays.message_for("c1"), Some(before));
    {
        let cached = handler.messages.lock().unwrap();
        let message = cached
            .get("c1")
            .unwrap()
            .iter()
            .find(|m| m.id == "child")
            .unwrap();
        assert_eq!(message.content, child);
    }
    sink.on_message(text("parent complete"), metadata("parent"));
    assert!(handler.display.overlays.message_for("c1").is_none());
}

#[test]
fn task_notification_groups_survive_the_live_display_and_encoder() {
    use mainframe_acp::encoder::{EncodedItem, ItemRole, encode};
    use mainframe_display::display_pipeline::prepare_messages_for_client;
    use serde_json::json;

    let handler = handler();
    let sink = handler.build_sink("c1", Some("session".into()));
    let emit = |id, group: &str, content| {
        let mut meta = metadata(id).unwrap();
        meta.turn_group = Some(group.into());
        meta.hidden_prompt_event = Some("Task finished".into());
        sink.on_message_with_presentation(
            content,
            Some(meta),
            context(group, PresentationState::Running),
        );
    };
    sink.on_message_with_presentation(
        vec![],
        metadata("empty"),
        context("first", PresentationState::Invalid),
    );
    emit("first-text", "first", text("First result"));
    let hidden_tool = serde_json::from_value(json!({
        "type": "tool_use", "id": "todo", "name": "TodoWrite", "input": {"todos": []}
    }))
    .unwrap();
    emit("hidden", "second", vec![hidden_tool]);
    sink.on_compact(Some("compact"));
    emit("second-text", "second", text("Second result"));

    let categories = serde_json::from_value(
        json!({"hidden": ["TodoWrite"], "explore": [], "progress": [], "subagent": []}),
    )
    .unwrap();
    let messages = handler.messages.lock().unwrap();
    let display = prepare_messages_for_client(messages.get("c1").unwrap(), Some(&categories));
    let items = encode(&display);
    let notifications: Vec<_> = items
        .iter()
        .filter_map(|item| match item {
            EncodedItem::Message {
                role: ItemRole::Agent,
                meta: Some(meta),
                ..
            } => {
                let message = meta.get("_mainframe.dev")?.get("messageMeta")?;
                message.get(HIDDEN_PROMPT_EVENT_KEY)?;
                message.get(TURN_GROUP_KEY)?.as_str()
            }
            _ => None,
        })
        .collect();
    assert_eq!(notifications, ["first", "second"]);
    assert!(!items.iter().any(|item| item.id() == "tool:todo"));
}

#[test]
fn a_reply_to_a_hidden_prompt_stands_apart_while_it_streams() {
    let handler = handler();
    let sink = handler.build_sink("c1", Some("session".into()));
    let mut first = metadata("first").unwrap();
    first.turn_group = Some("first".into());
    sink.on_message(text("I started a helper."), Some(first));
    for (group, containers) in [("first", 1), ("second", 2)] {
        sink.on_message_partial_in_group("next", text("The helper is done."), group);
        let mut messages = handler.messages.lock().unwrap().get("c1").unwrap().to_vec();
        messages.extend(handler.display.overlays.message_for("c1"));
        let display =
            mainframe_display::display_pipeline::prepare_messages_for_client(&messages, None);
        assert_eq!(display.len(), containers, "{group}");
    }
}
