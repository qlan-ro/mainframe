use super::eviction::MAX_CHATS;
use super::*;
use mainframe_types::chat::MessageContentNode;
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

pub(crate) fn tool(id: &str) -> MessageContent {
    serde_json::from_value(json!({"type":"tool_use","id":id,"name":"Bash","input":{}})).unwrap()
}

pub(crate) fn result(id: &str, error: bool) -> MessageContent {
    serde_json::from_value(
        json!({"type":"tool_result","toolUseId":id,"content":"","isError":error}),
    )
    .unwrap()
}

pub(crate) fn timings(cache: &MessageCache, chat: &str) -> Vec<Value> {
    timings_of(cache.get(chat).unwrap())
}

fn timings_of(messages: &[ChatMessage]) -> Vec<Value> {
    messages
        .iter()
        .flat_map(|m| &m.content)
        .filter(|b| matches!(b, MessageContent::Node(MessageContentNode::ToolUse { .. })))
        .map(|b| serde_json::to_value(b).unwrap()["timing"].clone())
        .collect()
}

fn timed(id: &str, timing: Value) -> MessageContent {
    serde_json::from_value(
        json!({"type":"tool_use","id":id,"name":"Bash","input":{},"timing":timing}),
    )
    .unwrap()
}

/// A cache whose clock reads the returned time.
fn clocked(now: u64) -> (MessageCache, Arc<AtomicU64>) {
    let clock = Arc::new(AtomicU64::new(now));
    let read = clock.clone();
    let cache = MessageCache::with_clock(Arc::new(move || read.load(Ordering::SeqCst)));
    (cache, clock)
}

fn message(cache: &MessageCache, chat: &str, blocks: Vec<MessageContent>) -> ChatMessage {
    cache.create_transient_message(chat, ChatMessageType::Assistant, blocks, None)
}

fn live(cache: &mut MessageCache, chat: &str, session: &str, blocks: Vec<MessageContent>) {
    let message = message(cache, chat, blocks);
    cache.append_live(chat, session, message);
}

fn reload(cache: &mut MessageCache, blocks: Vec<MessageContent>) {
    let message = message(cache, "c", blocks);
    cache.set("c", vec![message]);
}

#[test]
fn a_replay_keeps_known_timings_and_never_invents_one_from_the_clock() {
    let (mut cache, _) = clocked(9000);
    let known = json!({"startedAt":1000,"completedAt":1200});
    reload(&mut cache, vec![timed("a", known.clone()), tool("old")]);
    reload(
        &mut cache,
        vec![tool("a"), tool("old"), result("old", false)],
    );
    assert_eq!(timings(&cache, "c"), [known.clone(), Value::Null]);
    live(&mut cache, "c", "s", vec![tool("a"), tool("old")]);
    assert_eq!(
        timings(&cache, "c"),
        [known.clone(), Value::Null, known, Value::Null]
    );
}

#[test]
fn history_fills_only_a_missing_completion_and_its_running_call_can_still_end() {
    let (mut cache, clock) = clocked(1000);
    live(&mut cache, "c", "s", vec![tool("a")]);
    for completed in [1200, 9000] {
        let stored = json!({"startedAt":900,"completedAt":completed});
        reload(&mut cache, vec![timed("a", stored)]);
        let kept = json!({"startedAt":1000,"completedAt":1200});
        assert_eq!(timings(&cache, "c"), [kept], "{completed}");
    }

    reload(&mut cache, vec![timed("b", json!({"startedAt":1000}))]);
    live(&mut cache, "c", "s", vec![tool("b")]);
    clock.store(1300, Ordering::SeqCst);
    assert!(!cache.finish_tool_calls("c", "obsolete"));
    assert!(cache.finish_tool_calls("c", "s"));
    let ended = json!({"startedAt":1000,"completedAt":1300});
    assert_eq!(timings(&cache, "c"), [ended.clone(), ended]);
}

#[test]
fn a_reloaded_call_ends_once_with_its_owners_result_or_exit() {
    for by_exit in [false, true] {
        let (mut cache, clock) = clocked(1000);
        let end = |cache: &mut MessageCache, session: &str| {
            if by_exit {
                cache.finish_tool_calls("c", session);
            } else {
                live(cache, "c", session, vec![result("a", false)]);
            }
        };
        live(&mut cache, "c", "owner", vec![tool("a")]);
        live(&mut cache, "other", "owner", vec![tool("a")]);
        let replayed = ["a", "a", "legacy"].map(tool).into_iter();
        let results = ["a", "legacy"].map(|id| result(id, false));
        reload(&mut cache, replayed.chain(results).collect());

        let running = json!({"startedAt":1000});
        let ended = json!({"startedAt":1000,"completedAt":1200});
        for (time, session, timing) in [
            (1100, "obsolete", &running),
            (1200, "owner", &ended),
            (9000, "owner", &ended),
        ] {
            clock.store(time, Ordering::SeqCst);
            end(&mut cache, session);
            assert_eq!(
                timings(&cache, "c"),
                [timing.clone(), timing.clone(), Value::Null],
                "at {time}, by exit: {by_exit}"
            );
        }
        live(
            &mut cache,
            "c",
            "owner",
            vec![result("a", false), result("legacy", false)],
        );
        assert!(!cache.finish_tool_calls("c", "owner"), "already ended");
        assert_eq!(timings(&cache, "c"), [ended.clone(), ended, Value::Null]);
        assert_eq!(timings(&cache, "other"), [running], "by exit: {by_exit}");
    }
}

#[test]
fn timings_go_with_their_chat_and_an_evicted_snapshot_keeps_its_merged_ones() {
    let (mut cache, _) = clocked(1000);
    cache.pin("c");
    live(&mut cache, "c", "s", vec![tool("a")]);
    for id in 0..MAX_CHATS {
        cache.pin(&id.to_string());
        live(&mut cache, &id.to_string(), "s", vec![tool("a")]);
    }
    let running = json!({"startedAt":1000});
    cache.pinned.remove("c");
    let incoming = message(&cache, "c", vec![tool("a")]);
    let snapshot = cache.set_and_snapshot("c", vec![incoming.clone()]);
    assert_eq!(timings_of(&snapshot), std::slice::from_ref(&running));
    assert!(cache.get("c").is_none(), "evicted at once");

    cache.release("0");
    cache.delete("1");
    for gone in ["c", "0", "1"] {
        cache.set(gone, vec![incoming.clone()]);
        assert_eq!(timings(&cache, gone), [Value::Null], "{gone}");
    }
    cache.set("2", vec![incoming]);
    assert_eq!(timings(&cache, "2"), [running]);
}

#[test]
fn a_list_another_holder_shares_gets_its_timings_without_changing_theirs() {
    let (mut cache, _) = clocked(1000);
    live(&mut cache, "c", "s", vec![tool("a")]);
    let held = Arc::new(vec![message(&cache, "c", vec![tool("a")])]);
    let settled = cache.set_and_snapshot("c", held.clone());
    assert_eq!(timings_of(&settled), [json!({"startedAt":1000})]);
    assert_eq!(timings_of(&held), [Value::Null]);
}
