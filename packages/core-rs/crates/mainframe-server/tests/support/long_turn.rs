//! One Codex turn of `calls` MCP tool calls, as generated data, and the
//! viewer that receives its display updates.

use mainframe_acp::SessionState;
use mainframe_acp::encoder::delta::EncodedDelta;
use mainframe_acp::encoder::encode_containers;
use mainframe_acp::encoder::turns::LiveTurns;
use mainframe_acp::revision_log::RevisionLog;
use mainframe_adapter_api::SessionSink;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent};
use mainframe_chat::message_cache::MessageCache;
use mainframe_display::display_pipeline::prepare_messages_for_client;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::ChatMessage;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const RESULT_BYTES: usize = 4_800;

#[derive(Default)]
pub struct Layers {
    pub emissions: usize,
    pub encode: Duration,
    pub log: Duration,
    pub viewer: Duration,
    pub total: Duration,
    state: SessionState,
    record: Option<RevisionLog>,
    turns: Option<LiveTurns>,
}

impl Layers {
    pub fn reset(&mut self) {
        self.emissions = 0;
        for layer in [
            &mut self.encode,
            &mut self.log,
            &mut self.viewer,
            &mut self.total,
        ] {
            *layer = Duration::ZERO;
        }
    }
}

#[derive(Default)]
pub struct Viewer(pub Mutex<Layers>);

impl ChatSurface for Viewer {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        let ChatSurfaceEvent::DisplayRevision {
            delta, streaming, ..
        } = event
        else {
            return;
        };
        let mut layers = self.0.lock().unwrap();
        let layers = &mut *layers;
        let start = Instant::now();
        layers.emissions += 1;
        let full = || encode_containers(&delta.snapshot.materialize(), streaming);
        let encoded = if delta.full {
            let containers = full();
            let seeded = delta
                .snapshot
                .read(|messages| LiveTurns::seeded(messages, &containers));
            layers.turns = Some(seeded);
            EncodedDelta::full(containers)
        } else {
            let ordinals = delta.changes.iter().map(|(ordinal, _)| *ordinal);
            let turns = layers.turns.as_mut().unwrap();
            let changes = delta
                .snapshot
                .read(|messages| turns.apply(messages, ordinals, streaming));
            EncodedDelta {
                full: false,
                changes,
                len: delta.len,
            }
        };
        layers.encode += start.elapsed();
        let step = Instant::now();
        let log = layers
            .record
            .get_or_insert_with(|| RevisionLog::new("epoch".into()));
        log.record_delta(&encoded, full);
        layers.log += step.elapsed();
        let step = Instant::now();
        layers.state.apply(&encoded, full);
        layers.viewer += step.elapsed();
        drop((encoded, delta));
        layers.total += start.elapsed();
    }
}

pub struct LongTurn {
    pub cache: Arc<Mutex<MessageCache>>,
    pub viewer: Arc<Viewer>,
    sink: Arc<dyn SessionSink>,
    pub state: CodexSessionState,
}

impl LongTurn {
    pub fn with_calls(calls: usize) -> Self {
        let mut one = Self::empty();
        one.call("call-0");
        let template = one.cache.lock().unwrap().get("chat").unwrap().clone();
        let mut turn = Self::empty();
        let messages: Vec<ChatMessage> = (0..calls)
            .flat_map(|n| template.iter().map(move |message| renamed(message, n)))
            .collect();
        turn.cache.lock().unwrap().set("chat", messages);
        turn.call("last-call");
        turn.viewer.0.lock().unwrap().reset();
        turn
    }

    fn empty() -> Self {
        let cache = Arc::new(Mutex::new(MessageCache::new()));
        let handler = crate::presentation_support::handler(cache.clone(), "CollabAgent");
        let viewer = Arc::new(Viewer::default());
        handler.set_chat_surface(viewer.clone());
        let sink = handler.build_sink("chat", Some("session".into()));
        let mut turn = Self {
            cache,
            viewer,
            sink,
            state: CodexSessionState::default(),
        };
        turn.send("thread/started", json!({"thread": {"id": "parent"}}));
        turn.send(
            "turn/started",
            json!({"threadId": "parent", "turn": {"id": "turn"}}),
        );
        turn
    }

    fn send(&mut self, method: &str, params: Value) {
        handle_notification(method, &params, &self.sink, &mut self.state);
    }

    pub fn call(&mut self, id: &str) {
        self.send(
            "item/completed",
            json!({"threadId": "parent", "turnId": "turn", "item": {
                "id": id, "type": "mcpToolCall", "server": "files", "tool": "read",
                "arguments": {"path": "src/lib.rs"}, "status": "completed",
                "result": {"content": [{"type": "text", "text": "line of output\n".repeat(RESULT_BYTES / 15)}]},
            }}),
        );
    }

    pub fn delta(&mut self, text: &str) {
        self.send(
            "item/agentMessage/delta",
            json!({"threadId": "parent", "turnId": "turn", "itemId": "answer", "delta": text}),
        );
    }

    pub fn finish_answer(&mut self, text: &str) {
        self.send(
            "item/completed",
            json!({"threadId": "parent", "turnId": "turn", "item": {
                "id": "answer", "type": "agentMessage", "text": text, "phase": "final_answer",
            }}),
        );
    }

    /// What a viewer holds after a fold of the whole history as it is now.
    pub fn full_fold(&self) -> EncodedDelta {
        let history = self.cache.lock().unwrap().get("chat").unwrap().clone();
        let categories = crate::presentation_support::categories("CollabAgent");
        let messages = prepare_messages_for_client(&history, Some(&categories));
        EncodedDelta::full(encode_containers(&messages, None))
    }

    fn viewer_shows(&self, expected: &EncodedDelta) -> bool {
        let mut viewer = self.viewer.0.lock().unwrap();
        viewer.state.apply(expected, || unreachable!()).is_empty()
    }

    /// Wait for the viewer to hold exactly the `expected` transcript.
    pub async fn shown(&self, expected: &EncodedDelta) {
        let (deadline, interval) = (Duration::from_secs(60), Duration::from_millis(5));
        poll_until(deadline, interval, async || self.viewer_shows(expected))
            .await
            .expect("the held update never went out whole");
    }
}

fn renamed(message: &ChatMessage, n: usize) -> ChatMessage {
    let text = serde_json::to_string(message).unwrap();
    serde_json::from_str(&text.replace("call-0", &format!("call-{n}"))).unwrap()
}
