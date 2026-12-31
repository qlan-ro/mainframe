use std::sync::{Arc, Mutex};

use mainframe_display::incremental::IncrementalProjector;
use mainframe_display::{
    DisplayDelta, DisplayProjector, DisplaySnapshot, ProjectionInput, ProjectionStats, RawChange,
};
use mainframe_types::chat::MessageContentNode;
use mainframe_types::content::LeafContent;

use super::super::eviction::MAX_CHATS;
use super::super::tests::msg;
use super::*;

fn queued(id: &str) -> ChatMessage {
    let metadata = HashMap::from([
        ("queued".to_string(), true.into()),
        ("uuid".to_string(), id.into()),
    ]);
    ChatMessage {
        metadata: Some(metadata),
        ..msg(id)
    }
}

fn tool_call(id: &str) -> ChatMessage {
    ChatMessage {
        r#type: ChatMessageType::Assistant,
        content: vec![MessageContent::Node(MessageContentNode::ToolUse {
            id: "tool-1".to_string(),
            name: "SendMessage".to_string(),
            input: Default::default(),
            timing: None,
            command_execution: None,
            parent_tool_use_id: None,
        })],
        ..msg(id)
    }
}

fn child(parent: &str) -> MessageContent {
    MessageContent::Leaf(LeafContent::Text {
        text: "child output".to_string(),
        parent_tool_use_id: Some(parent.to_string()),
    })
}

/// `c1`'s message ids in order, `*` on those with queue metadata left.
fn rows(cache: &MessageCache) -> String {
    let marked = |m: &ChatMessage| {
        let queued = m
            .metadata
            .as_ref()
            .is_some_and(|md| md.contains_key("queued") || md.contains_key("uuid"));
        format!("{}{}", m.id, if queued { "*" } else { "" })
    };
    let rows: Vec<_> = cache.get("c1").unwrap().iter().map(marked).collect();
    rows.join(" ")
}

fn real_projector() -> Box<dyn DisplayProjector> {
    Box::new(IncrementalProjector::new())
}

struct Recorder(Arc<Mutex<Vec<RawChange>>>);

impl DisplayProjector for Recorder {
    fn project(&mut self, mut input: ProjectionInput<'_>) -> DisplayDelta {
        self.0.lock().unwrap().extend(input.changes.drain());
        DisplayDelta {
            full: false,
            changes: Vec::new(),
            len: input.raw.len(),
            snapshot: DisplaySnapshot::new(Vec::new()),
            stats: ProjectionStats::default(),
        }
    }
}

fn describe(change: &RawChange) -> String {
    match change {
        RawChange::Appended => "appended".to_string(),
        RawChange::Nested(at) => format!("nested {at}"),
        RawChange::Structural(from) => format!("from {from}"),
        RawChange::Timing(id, timing) => {
            let ended = timing.and_then(|timing| timing.completed_at);
            format!("{id} ended {ended:?}")
        }
    }
}

fn drop_unconfirmed(cache: &mut MessageCache, chat: &str, retained: &[&str]) -> bool {
    let retained = retained.iter().map(|id| id.to_string()).collect();
    cache.drop_unconfirmed(chat, &retained)
}

#[test]
fn every_mutation_journals_what_the_projector_must_refold() {
    let untouched = "a t q1* q2*";
    for (case, journal, after) in [
        ("append", "appended", "a t q1* q2* x"),
        ("append live", "appended", "a t q1* q2* x"),
        ("nest", "nested 1", untouched),
        ("nest, unknown parent", "", untouched),
        ("finish", "tool-1 ended Some(1000)", untouched),
        ("finish, other session", "", untouched),
        ("remove", "from 1", "a q1* q2*"),
        ("remove, unknown", "", untouched),
        ("remove, unknown chat", "", untouched),
        ("move", "from 0", "t q1* q2* a"),
        ("move, already last", "from 3", untouched),
        ("move, unknown", "", untouched),
        ("move, unknown chat", "", untouched),
        ("strip and move", "from 2", "a t q2* q1"),
        ("strip and move, unknown", "", untouched),
        ("strip and move, unknown chat", "", untouched),
        ("drop unconfirmed", "from 2", "a t"),
        ("drop unconfirmed, q1 retained", "from 3", "a t q1*"),
        ("drop unconfirmed, all retained", "", untouched),
        ("drop unconfirmed, unknown chat", "", untouched),
    ] {
        let mut cache = MessageCache::with_clock(Arc::new(|| 1000));
        for message in [msg("a"), tool_call("t"), queued("q1"), queued("q2")] {
            cache.append_live("c1", "s1", message);
        }
        let journaled = Arc::new(Mutex::new(Vec::new()));
        let recorder = Recorder(journaled.clone());
        cache.project_display("c1", None, None, || Box::new(recorder));

        let child = |parent| vec![child(parent)];
        let changed = match case {
            "append" => {
                cache.append("c1", msg("x"));
                true
            }
            "append live" => {
                cache.append_live("c1", "s1", msg("x"));
                true
            }
            "nest" => cache.append_nested_live("c1", "s1", "tool-1", child("tool-1"), None),
            "nest, unknown parent" => {
                cache.append_nested_live("c1", "s1", "tool-2", child("tool-2"), None)
            }
            "finish" => cache.finish_tool_calls("c1", "s1"),
            "finish, other session" => cache.finish_tool_calls("c1", "s2"),
            "remove" => cache.remove_by_id("c1", "t"),
            "remove, unknown" => cache.remove_by_id("c1", "x"),
            "remove, unknown chat" => cache.remove_by_id("x", "a"),
            "move" => cache.move_to_end("c1", "a"),
            "move, already last" => cache.move_to_end("c1", "q2"),
            "move, unknown" => cache.move_to_end("c1", "x"),
            "move, unknown chat" => cache.move_to_end("x", "a"),
            "strip and move" => cache.strip_queued_and_move_to_end("c1", "q1"),
            "strip and move, unknown" => cache.strip_queued_and_move_to_end("c1", "x"),
            "strip and move, unknown chat" => cache.strip_queued_and_move_to_end("x", "a"),
            "drop unconfirmed" => drop_unconfirmed(&mut cache, "c1", &[]),
            "drop unconfirmed, q1 retained" => drop_unconfirmed(&mut cache, "c1", &["q1"]),
            "drop unconfirmed, all retained" => drop_unconfirmed(&mut cache, "c1", &["q1", "q2"]),
            "drop unconfirmed, unknown chat" => drop_unconfirmed(&mut cache, "x", &[]),
            _ => unreachable!("{case}"),
        };

        assert_eq!(changed, !journal.is_empty(), "{case}");
        assert_eq!(rows(&cache), after, "{case}");
        let delta = cache.project_display("c1", None, None, || panic!("{case}: slot dropped"));
        assert!(!delta.full, "{case}");
        let journaled: Vec<_> = journaled.lock().unwrap().iter().map(describe).collect();
        assert_eq!(journaled.join(", "), journal, "{case}");
    }
}

#[test]
fn replacing_or_dropping_a_history_drops_its_projection() {
    type Mutation = fn(&mut MessageCache);
    let table: [(&str, Mutation); 5] = [
        ("delete", |c| c.delete("c1")),
        ("release", |c| c.release("c1")),
        ("set", |c| c.set("c1", vec![msg("b")])),
        ("set and snapshot", |c| {
            c.set_and_snapshot("c1", vec![msg("b")]);
        }),
        ("eviction", |c| {
            for n in 0..MAX_CHATS {
                c.set(&format!("chat-{n}"), vec![msg("m")]);
            }
        }),
    ];
    for (case, mutate) in table {
        let mut cache = MessageCache::new();
        cache.set("c1", vec![msg("a")]);
        cache.project_display("c1", None, None, real_projector);
        assert!(cache.has_projection("c1"), "{case}");
        mutate(&mut cache);
        assert!(!cache.has_projection("c1"), "{case}");
    }
}

#[test]
fn what_a_snapshot_read_ahead_goes_out_with_the_next_emission() {
    let mut cache = MessageCache::new();
    let empty = cache.display_snapshot("c1", &[], None, None, real_projector);
    assert!(empty.is_empty());
    cache.append("c1", msg("a"));
    let delta = cache.project_display("c1", None, None, || unreachable!());
    assert!(delta.full, "nothing was emitted before");
    assert_eq!(delta.len, 1);
    assert_eq!(delta.snapshot.materialize()[0].id, "a");
    assert!(cache.unemitted_ordinals("c1").is_empty());

    cache.append_live("c1", "s1", msg("b"));
    let raw = cache.shared("c1").unwrap();
    cache.display_snapshot("c1", &raw, None, None, || unreachable!());
    let ahead = cache.unemitted_ordinals("c1");
    assert!(ahead.contains(&1));
    let delta = cache.project_display("c1", None, None, || unreachable!());
    assert!(!delta.full);
    let emitted: Vec<_> = delta.changes.iter().map(|(ordinal, _)| *ordinal).collect();
    assert_eq!(emitted, ahead);
    assert!(cache.unemitted_ordinals("c1").is_empty());
}

#[test]
fn a_nested_record_encodes_as_its_own_container_under_its_tool() {
    use mainframe_acp::encoder::{EncodedItem, encode};
    let mut cache = MessageCache::new();
    cache.set("c1", vec![msg("a"), tool_call("t")]);
    let blocks = vec![child("tool-1")];
    let record = Some(("child-record", false));
    assert!(cache.append_nested_live("c1", "s1", "tool-1", blocks, record));

    let display = mainframe_display::display_pipeline::prepare_messages_for_client(
        cache.get("c1").unwrap(),
        Some(&mainframe_types::display::ToolCategories {
            explore: Default::default(),
            hidden: Default::default(),
            progress: Default::default(),
            subagent: Default::default(),
        }),
    );
    assert!(encode(&display).iter().any(|item| {
        let EncodedItem::Message {
            meta: Some(meta), ..
        } = item
        else {
            return false;
        };
        let meta = &meta["_mainframe.dev"];
        meta["containerId"] == "child-record" && meta["parentToolCallId"] == "tool:tool-1"
    }));
}

#[test]
fn a_display_release_keeps_the_generation_and_its_activity_tokens_never_repeat() {
    let mut cache = MessageCache::new();
    cache.set("c1", vec![msg("a")]);
    cache.note_activity("c1");
    assert!(!cache.holds_display("c1"), "never released, owes nothing");
    cache.project_display("c1", None, None, real_projector);
    let generation = cache.generation("c1");
    let seen = cache.activity("c1");

    let outcome = cache.release_display_if("c1", seen, || true);
    assert_eq!(outcome, ReleaseOutcome::Released);
    assert_eq!(
        cache.generation("c1"),
        generation,
        "persisted tails and validations stay current"
    );
    cache.note_activity("c1");
    assert!(cache.owes_log_release("c1"));

    cache.forget_release_state("c1");
    assert_eq!(cache.activity("c1"), 0, "the teardown forgets the token");
    assert!(!cache.owes_log_release("c1"), "and the owed notice");
    cache.note_activity("c1");
    assert!(cache.activity("c1") > seen);
}
