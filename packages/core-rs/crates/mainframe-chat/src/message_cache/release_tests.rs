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

/// Release with no viewer and no use since the token was read.
fn release(cache: &mut MessageCache) -> ReleaseOutcome {
    let seen = cache.activity("c1");
    cache.release_display_if("c1", seen, || true)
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

    assert_eq!(release(&mut cache), ReleaseOutcome::Released);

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

    assert_eq!(
        cache.release_display_if("c1", seen, || true),
        ReleaseOutcome::Kept
    );
    assert!(cache.has_projection("c1"));
}

#[test]
fn the_next_projection_after_a_release_is_a_full_rebuild_with_the_same_display() {
    let mut cache = projected();
    let before = cache.project_display("c1", None, None, || Box::new(IncrementalProjector::new()));
    let before = before.snapshot.materialize();
    release(&mut cache);

    let after = cache.project_display("c1", None, None, || Box::new(IncrementalProjector::new()));

    assert!(after.full, "a rebuilt projection starts with a full delta");
    assert_eq!(after.snapshot.materialize(), before);
}

#[test]
fn a_viewer_seen_at_the_decision_keeps_the_projection() {
    let mut cache = projected();
    let seen = cache.activity("c1");

    assert_eq!(
        cache.release_display_if("c1", seen, || false),
        ReleaseOutcome::Kept
    );
    assert!(cache.has_projection("c1"));
}

/// A viewer that attached during the release kept the revision log, then
/// left without rebuilding the projection. Its touches moved the activity, so
/// the chat owes one more notice; with no use after that, it owes nothing.
#[test]
fn a_released_chat_used_without_a_rebuild_owes_one_log_release() {
    let mut cache = projected();
    assert_eq!(release(&mut cache), ReleaseOutcome::Released);
    assert!(
        !cache.holds_display("c1"),
        "nothing owed after a clean release"
    );

    cache.note_activity("c1");
    cache.note_activity("c1");
    assert!(cache.owes_log_release("c1"));
    let seen = cache.activity("c1");
    assert_eq!(
        cache.release_display_if("c1", seen, || false),
        ReleaseOutcome::Kept,
        "still viewed"
    );

    assert_eq!(release(&mut cache), ReleaseOutcome::LogOnly);
    assert!(!cache.holds_display("c1"));
    assert_eq!(release(&mut cache), ReleaseOutcome::Kept);
}

#[test]
fn a_chat_never_released_owes_no_log_release() {
    let mut cache = MessageCache::new();
    cache.set("c1", vec![message("m1")]);
    cache.note_activity("c1");

    assert!(!cache.holds_display("c1"));
    assert_eq!(release(&mut cache), ReleaseOutcome::Kept);
}

/// Activity tokens never repeat, even for a chat torn down and loaded again,
/// so a release that read a token before the teardown can never match after.
#[test]
fn activity_tokens_never_repeat_and_teardown_forgets_them() {
    let mut cache = projected();
    cache.note_activity("c1");
    let before = cache.activity("c1");
    release(&mut cache);

    cache.forget_release_state("c1");
    assert_eq!(cache.activity("c1"), 0, "the teardown forgets the token");
    assert!(!cache.owes_log_release("c1"), "and the owed notice");

    cache.note_activity("c2");
    cache.note_activity("c1");
    assert_ne!(cache.activity("c1"), before);
    assert!(cache.activity("c1") > before);
}
