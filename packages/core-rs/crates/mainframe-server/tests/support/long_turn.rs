//! One Codex turn of `calls` MCP tool calls, as generated data.

use mainframe_adapter_api::SessionSink;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_chat::chat_surface::ChatSurface;
use mainframe_chat::message_cache::MessageCache;
use mainframe_display::display_pipeline::prepare_messages_for_client;
use mainframe_types::chat::ChatMessage;
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

const RESULT_BYTES: usize = 4_800;

pub struct LongTurn {
    chat_id: String,
    cache: Arc<Mutex<MessageCache>>,
    sink: Arc<dyn SessionSink>,
    state: CodexSessionState,
}

impl LongTurn {
    /// `surface` sees the turn from its last call on.
    pub fn with_calls(calls: usize, chat_id: &str, surface: Arc<dyn ChatSurface>) -> Self {
        let mut one = Self::empty(chat_id, None);
        one.call("call-0");
        let template = one.history();
        let mut turn = Self::empty(chat_id, Some(surface));
        let messages: Vec<ChatMessage> = (0..calls)
            .flat_map(|n| template.iter().map(move |message| renamed(message, n)))
            .collect();
        turn.cache.lock().unwrap().set(chat_id, messages);
        turn.call("last-call");
        turn
    }

    fn empty(chat_id: &str, surface: Option<Arc<dyn ChatSurface>>) -> Self {
        let cache = Arc::new(Mutex::new(MessageCache::new()));
        let handler = crate::presentation_support::handler(cache.clone(), "CollabAgent");
        if let Some(surface) = surface {
            handler.set_chat_surface(surface);
        }
        let sink = handler.build_sink(chat_id, Some("session".into()));
        let mut turn = Self {
            chat_id: chat_id.into(),
            cache,
            sink,
            state: CodexSessionState::default(),
        };
        turn.state.agent_message_partial.emit_interval_ms = 0;
        turn.send("thread/started", json!({"thread": {"id": "parent"}}));
        turn.send(
            "turn/started",
            json!({"threadId": "parent", "turn": {"id": "turn"}}),
        );
        turn
    }

    fn history(&self) -> Vec<ChatMessage> {
        let cache = self.cache.lock().unwrap();
        cache.get(&self.chat_id).unwrap().clone()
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

    /// The whole history as it is now, folded from scratch.
    pub fn full_fold(&self) -> Vec<DisplayMessage> {
        let categories = crate::presentation_support::categories("CollabAgent");
        prepare_messages_for_client(&self.history(), Some(&categories))
    }
}

fn renamed(message: &ChatMessage, n: usize) -> ChatMessage {
    let text = serde_json::to_string(message).unwrap();
    serde_json::from_str(&text.replace("call-0", &format!("call-{n}"))).unwrap()
}
