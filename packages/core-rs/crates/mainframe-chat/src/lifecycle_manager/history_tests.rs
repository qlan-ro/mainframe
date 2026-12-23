use super::restore_history;
use crate::message_cache::MessageCache;
use mainframe_display::incremental::IncrementalProjector;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use std::sync::Arc;

fn message(id: &str, role: ChatMessageType) -> ChatMessage {
    ChatMessage {
        id: id.into(),
        chat_id: "c".into(),
        r#type: role,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: id.into(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-10-20T00:00:00Z".into(),
        metadata: None,
    }
}

#[test]
fn a_reload_replaces_the_projection_only_when_the_history_changed() {
    let mut cache = MessageCache::new();
    for id in ["first", "replacement"] {
        let incoming = vec![message(id, ChatMessageType::User)];
        assert_eq!(
            restore_history(&mut cache, "c", incoming.clone()),
            (Arc::new(incoming), true)
        );
        let projected =
            cache.project_display("c", None, None, || Box::new(IncrementalProjector::new()));
        assert!(projected.full, "{id}");
    }

    cache.append("c", message("pending", ChatMessageType::User));
    let raw = cache.get("c").unwrap().clone();
    let overlay = message("live", ChatMessageType::Assistant);
    cache.display_snapshot("c", &raw, Some(&overlay), None, || unreachable!());
    assert_eq!(
        restore_history(&mut cache, "c", raw.clone()),
        (Arc::new(raw), false)
    );

    let delta = cache.project_display("c", Some(&overlay), None, || {
        panic!("an identical reload discarded the projection")
    });
    assert!(!delta.full);
    assert_eq!(delta.stats.full_rebuilds, 0);
    assert_eq!(delta.len, 3);
    let (ordinals, shown): (Vec<_>, Vec<_>) = delta.changes.into_iter().unzip();
    assert_eq!(ordinals, [0, 1, 2]);
    let ids: Vec<_> = shown.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, ["replacement", "pending", "live"]);
    assert_eq!(delta.snapshot.materialize(), shown);
}
