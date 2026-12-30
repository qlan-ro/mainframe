use super::*;
use mainframe_types::content::LeafContent;
use std::sync::Mutex;

pub(super) fn msg(id: &str) -> ChatMessage {
    ChatMessage {
        id: id.to_string(),
        chat_id: "c1".to_string(),
        r#type: ChatMessageType::User,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: id.to_string(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-11-28T00:00:00Z".to_string(),
        metadata: None,
    }
}

#[test]
fn a_long_history_keeps_every_message() {
    let messages: Vec<_> = (0..2_500).map(|n| msg(&n.to_string())).collect();
    let mut cache = MessageCache::new();
    cache.set("set", messages.clone());
    for message in &messages {
        cache.append("appended", message.clone());
    }
    for chat in ["set", "appended"] {
        assert!(cache.get(chat) == Some(&messages), "{chat}");
    }
}

#[test]
fn eviction_takes_the_oldest_unpinned_chat_and_a_release_unpins() {
    let mut cache = MessageCache::new();
    let fill = |cache: &mut MessageCache, name: &str, pin: bool| {
        for n in 0..eviction::MAX_CHATS {
            let id = format!("{name}-{n}");
            if pin {
                cache.pin(&id);
            }
            cache.set(&id, vec![msg("m")]);
        }
    };
    cache.pin("a");
    cache.set("a", vec![msg("a")]);
    fill(&mut cache, "first", false);
    assert!(cache.get("a").is_some(), "a pinned chat stays");
    assert!(cache.get("first-0").is_none(), "the oldest unpinned goes");
    assert!(cache.get("first-1").is_some());

    cache.release("a");
    assert!(cache.get("a").is_none(), "a release deletes the entry");
    cache.set("a", vec![msg("a")]);
    fill(&mut cache, "pinned", true);
    assert!(cache.get("a").is_none(), "a release unpinned it");
    cache.pin("b");
    cache.set("b", vec![msg("b")]);
    fill(&mut cache, "pinned", true);
    for id in ["b", "pinned-0", "pinned-49"] {
        assert!(cache.get(id).is_some(), "{id}: every entry is pinned");
    }

    let shared = Mutex::new(cache);
    eviction::unpin(&shared, "b");
    let cache = shared.into_inner().unwrap();
    assert!(cache.get("b").is_none(), "over the limit, it goes at once");
}

#[test]
fn a_byte_budget_drops_the_oldest_unpinned_histories_only() {
    let mut cache = MessageCache::new();
    let long = |id: &str| msg(&id.repeat(1_000));
    for chat in ["loaded", "old", "newer", "newest"] {
        cache.pin(chat);
        cache.set(chat, vec![long("a")]);
        cache.append(chat, long("b"));
    }
    let shared = Mutex::new(cache);
    for chat in ["old", "newer", "newest"] {
        eviction::unpin(&shared, chat);
    }
    let mut cache = shared.into_inner().unwrap();
    let one = eviction::history_bytes(&cache.get("old").unwrap()[..]);
    let kept = |cache: &MessageCache| {
        ["loaded", "old", "newer", "newest"].map(|chat| cache.get(chat).is_some())
    };

    cache.evict_to(3 * one, "newest");
    assert_eq!(kept(&cache), [true; 4], "within the budget");

    cache.append("newest", long("c"));
    cache.evict_to(3 * one, "newest");
    assert_eq!(kept(&cache), [true, false, true, true]);

    cache.evict_to(0, "newest");
    assert_eq!(
        kept(&cache),
        [true, false, false, true],
        "not the current one"
    );
}
