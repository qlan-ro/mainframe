use super::*;
use mainframe_display::incremental::IncrementalProjector;
use mainframe_types::content::LeafContent;

fn message(id: &str) -> ChatMessage {
    ChatMessage {
        id: id.to_owned(),
        chat_id: "c1".to_owned(),
        r#type: ChatMessageType::User,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: "synthetic".to_owned(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-11-28T00:00:00Z".to_owned(),
        metadata: None,
    }
}

fn projected() -> MessageCache {
    let mut cache = MessageCache::new();
    cache.pin("c1");
    cache.set("c1", vec![message("m1"), message("m2")]);
    cache.project_display("c1", None, None, || Box::new(IncrementalProjector::new()));
    cache
}

#[test]
fn a_release_drops_the_projection_and_keeps_the_raw_history_and_its_generation() {
    let mut cache = projected();
    let generation = cache.generation("c1");

    assert!(cache.release_projection_if_unused("c1", cache.activity("c1")));

    assert!(!cache.has_projection("c1"));
    assert_eq!(cache.get("c1").map(Vec::len), Some(2), "the raw list stays");
    assert_eq!(
        cache.generation("c1"),
        generation,
        "persisted tails and validations stay current"
    );
}

#[test]
fn a_release_clears_nothing_once_the_chat_was_used_after_the_decision() {
    let mut cache = projected();
    let seen = cache.activity("c1");
    cache.note_activity("c1");

    assert!(!cache.release_projection_if_unused("c1", seen));
    assert!(cache.has_projection("c1"));
}

#[test]
fn the_next_projection_after_a_release_is_a_full_rebuild_with_the_same_display() {
    let mut cache = projected();
    let before = cache.project_display("c1", None, None, || Box::new(IncrementalProjector::new()));
    let before = before.snapshot.materialize();
    cache.release_projection_if_unused("c1", cache.activity("c1"));

    let after = cache.project_display("c1", None, None, || Box::new(IncrementalProjector::new()));

    assert!(after.full, "a rebuilt projection starts with a full delta");
    assert_eq!(after.snapshot.materialize(), before);
}
