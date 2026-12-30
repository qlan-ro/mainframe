#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]
use crate::presentation_support as support;
use mainframe_acp::encoder::{EncodedItem, encode_revision};
use mainframe_adapter_api::SessionSink;
use mainframe_adapter_claude::{events::handle_stdout, session::ClaudeSession};
use mainframe_chat::{event_handler::EventHandler, message_cache::MessageCache};
use mainframe_types::adapter::SessionOptions;
use mainframe_types::display::DisplayContent;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use support::*;
struct Harness {
    cache: Arc<Mutex<MessageCache>>,
    handler: EventHandler,
    sink: Arc<dyn SessionSink>,
    session: ClaudeSession,
    surface: Arc<RevisionSurface>,
}
impl Harness {
    fn new() -> Self {
        let cache = Arc::new(Mutex::new(MessageCache::new()));
        let handler = handler(cache.clone(), "Task");
        let surface = Arc::new(RevisionSurface::default());
        handler.set_chat_surface(surface.clone());
        let sink = handler.build_sink("chat", Some("session".into()));
        let session = ClaudeSession::new(
            SessionOptions {
                codex_home: None,
                project_path: "/tmp".into(),
                chat_id: None,
                mainframe_chat_id: "chat".into(),
                session_file_path: None,
                fork_source: None,
            },
            None,
            Arc::new(mainframe_background_tasks::tracker::BackgroundTaskTracker::new()),
            Arc::new(mainframe_claude_workflows::store::ClaudeWorkflowStore::new()),
            mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
        );
        Self {
            cache,
            handler,
            sink,
            session,
            surface,
        }
    }
    fn send(&self, event: Value) {
        handle_stdout(&self.session, format!("{event}\n").as_bytes(), &*self.sink);
    }
    fn assistant(&self, id: &str, uuid: &str, text: &str) {
        self.send(json!({"type":"assistant","session_id":"provider-session","uuid":uuid,"message":{"id":id,"model":"model","content":[{"type":"text","text":text}]}}));
    }
    fn stream(&self, event: Value) {
        self.send(json!({"type":"stream_event","session_id":"provider-session","event":event}));
    }
    fn finish(&self) {
        self.stream(json!({"type":"message_delta","delta":{"stop_reason":"end_turn"}}));
        self.send(json!({"type":"result","session_id":"provider-session","subtype":"success","is_error":false,"duration_ms":120}));
    }
    fn encoded(&self) -> Vec<EncodedItem> {
        let (m, s) = self.surface.revisions().pop().unwrap();
        encode_revision(&m, s)
    }
}
fn sources(items: &[EncodedItem]) -> Vec<Value> {
    items
        .iter()
        .flat_map(|i| {
            let meta = match i {
                EncodedItem::Message { meta, .. }
                | EncodedItem::Thought { meta, .. }
                | EncodedItem::ToolCall { meta, .. } => meta,
            };
            meta.as_ref()
                .and_then(|v| v["_mainframe.dev"]["presentationSources"]["sources"].as_array())
                .cloned()
                .unwrap_or_default()
        })
        .collect()
}
#[tokio::test]
async fn late_final_metadata_preserves_unicode_native_container_and_replay() {
    let h = Harness::new();
    h.assistant("work", "work-entry", "🦀work");
    h.stream(json!({"type":"message_start","message":{"id":"final"}}));
    h.assistant("final", "final-entry", "e\u{301}answer");
    let before = h.encoded();
    assert!(
        sources(&before)
            .iter()
            .all(|s| s["presentation"]["finalEligible"] == false)
    );
    h.finish();
    let after = h.encoded();
    assert_eq!(
        before.iter().map(EncodedItem::id).collect::<Vec<_>>(),
        after.iter().map(EncodedItem::id).collect::<Vec<_>>()
    );
    let p = sources(&after);
    assert!(p.iter().any(|s| s["sourceMessageId"] == "final"
        && s["presentation"]["finalEligible"] == true
        && s["presentation"]["state"] == "completed"));
    assert!(
        p.iter()
            .any(|s| s["sourceMessageId"] == "work" && s["presentation"]["phase"] == "work")
    );
    assert_legacy_parity(&h);
    let (messages, streaming) = h.surface.revisions().pop().unwrap();
    assert_eq!(
        replay(&Snapshot(messages, streaming), json!({"type":"start"}))
            .await
            .items,
        after
    );
}
#[test]
fn child_completion_does_not_take_parent_partial_or_final_membership() {
    let h = Harness::new();
    h.assistant("work", "work-entry", "working");
    h.stream(json!({"type":"message_start","message":{"id":"final"}}));
    h.stream(json!({"type":"content_block_start","content_block":{"type":"text"}}));
    h.stream(json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"answer"}}));
    let before = h.handler.current_overlay_message("chat").unwrap();
    h.send(json!({"type":"assistant","parent_tool_use_id":"task","session_id":"provider-session","uuid":"child-entry","message":{"id":"child","stop_reason":"end_turn","content":[{"type":"text","text":"child"}]}}));
    assert_eq!(h.handler.current_overlay_message("chat"), Some(before));
    h.assistant("final", "final-entry", "answer continued");
    h.finish();
    assert!(h.handler.current_overlay_message("chat").is_none());
    let p = sources(&h.encoded());
    assert!(
        p.iter()
            .any(|s| s["sourceMessageId"] == "final" && s["presentation"]["finalEligible"] == true)
    );
    assert!(!p.iter().any(|s| s["sourceMessageId"] == "child"));
}
/// Each message's id, what woke its turn and what it says.
type Shown = Vec<(String, Value, Vec<String>)>;
impl Harness {
    fn shown(&self) -> Shown {
        let (messages, _) = self.surface.revisions().pop().unwrap();
        let said = |block: &DisplayContent| {
            let block = json!(block);
            ["text", "thinking", "name"]
                .iter()
                .find_map(|key| Some(block[key].as_str()?.to_owned()))
        };
        messages
            .iter()
            .map(|m| {
                let woke = json!(m.metadata)["hiddenPromptEvent"].clone();
                let said = m.content.iter().filter_map(said).collect();
                (m.id.clone(), woke, said)
            })
            .collect()
    }
    /// Streams `text` as a block of `id`, then lands it; what was shown each time.
    fn block(&self, id: &str, uuid: &str, kind: &str, text: &str) -> [Shown; 2] {
        let delta = format!("{kind}_delta");
        self.stream(json!({"type":"content_block_start","content_block":{"type":kind}}));
        self.stream(json!({"type":"content_block_delta","delta":{"type":delta,kind:text}}));
        // The adapter emits a message's partials at most every 50 ms: the next delta past that shows it.
        let deadline = Instant::now() + Duration::from_secs(5);
        while self.handler.current_overlay_message("chat").is_none() {
            assert!(Instant::now() < deadline, "{text} did not stream");
            self.stream(json!({"type":"content_block_delta","delta":{"type":delta,kind:""}}));
        }
        let streaming = self.shown();
        self.land(id, uuid, json!({"type":kind,kind:text}));
        [streaming, self.shown()]
    }
    fn land(&self, id: &str, uuid: &str, block: Value) {
        self.send(
            json!({"type":"assistant","session_id":"provider-session","uuid":uuid,
            "message":{"id":id,"model":"model","content":[block]}}),
        );
    }
}
#[test]
fn a_woken_turn_streams_into_one_message_and_leaves_the_answer_before_it_alone() {
    for thinks in [true, false] {
        let h = Harness::new();
        h.assistant("before", "before-entry", "Not yet.");
        h.finish();
        h.send(json!({"type":"system","subtype":"task_notification","session_id":"provider-session","uuid":"end",
            "task_id":"t1","tool_use_id":"c1","status":"completed","summary":"Tests passed"}));
        h.send(json!({"type":"system","subtype":"init","session_id":"provider-session"}));
        let mut said: Vec<&str> = Vec::new();
        let mut step = |shown: &[Shown], text: &'static str| {
            said.push(text);
            let said: Vec<String> = said.iter().map(|text| text.to_string()).collect();
            let expected = vec![
                (
                    "before".to_owned(),
                    Value::Null,
                    vec!["Not yet.".to_owned()],
                ),
                ("m1".to_owned(), json!("Tests passed"), said),
            ];
            for shown in shown {
                assert_eq!(shown, &expected, "thinks: {thinks}");
            }
        };
        h.stream(json!({"type":"message_start","message":{"id":"m1"}}));
        if thinks {
            step(
                &h.block("m1", "m1-1", "thinking", "Read the logs"),
                "Read the logs",
            );
        }
        step(&h.block("m1", "m1-2", "text", "Reading."), "Reading.");
        h.land(
            "m1",
            "m1-3",
            json!({"type":"tool_use","id":"tu1","name":"Bash","input":{"command":"ls"}}),
        );
        h.send(
            json!({"type":"user","session_id":"provider-session","uuid":"r1","message":{"content":[
            {"type":"tool_result","tool_use_id":"tu1","content":"ok"}]}}),
        );
        step(&[h.shown()], "Bash");
        h.stream(json!({"type":"message_start","message":{"id":"m2"}}));
        step(&h.block("m2", "m2-1", "text", "All green."), "All green.");
        h.finish();
        let settled = h.shown();
        assert_eq!(settled.last().unwrap().0, "m1");
        assert_eq!(settled.len(), 2);
    }
}
#[test]
fn an_ordinary_turns_partial_carries_only_its_presentation() {
    let h = Harness::new();
    h.stream(json!({"type":"message_start","message":{"id":"m1"}}));
    h.stream(json!({"type":"content_block_start","content_block":{"type":"text"}}));
    h.stream(json!({"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello."}}));
    let overlay = h.handler.current_overlay_message("chat").unwrap();
    let mut keys: Vec<String> = overlay.metadata.unwrap().into_keys().collect();
    keys.sort();
    assert_eq!(keys, ["presentationStreaming", "transcriptPresentation"]);
}
fn assert_legacy_parity(h: &Harness) {
    let mut raw = h.cache.lock().unwrap().get("chat").unwrap().clone();
    for m in &mut raw {
        if let Some(meta) = &mut m.metadata {
            meta.remove("transcriptPresentation");
        }
    }
    let display = mainframe_display::display_pipeline::prepare_messages_for_client(
        &raw,
        Some(&mainframe_types::display::ToolCategories {
            subagent: std::collections::HashSet::from(["Task".into()]),
            hidden: Default::default(),
            explore: Default::default(),
            progress: Default::default(),
        }),
    );
    let mut legacy = encode_revision(&display, None);
    let mut actual = h.encoded();
    for item in actual.iter_mut().chain(legacy.iter_mut()) {
        let meta = match item {
            EncodedItem::Message { meta, .. }
            | EncodedItem::Thought { meta, .. }
            | EncodedItem::ToolCall { meta, .. } => meta,
        };
        if let Some(v) = meta {
            let meta = v["_mainframe.dev"].as_object_mut().unwrap();
            meta.remove("presentationSources");
            // The turn's facts read presentation timings the legacy side lacks.
            if let Some(turn) = meta.get_mut("turn").and_then(|turn| turn.as_object_mut()) {
                turn.remove("facts");
            }
            if meta.get("messageMeta") == Some(&json!({})) {
                meta.remove("messageMeta");
            }
        }
    }
    assert_eq!(actual, legacy);
}
