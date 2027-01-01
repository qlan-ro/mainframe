mod usage;

use crate::tool::{Call, Shape};
use chrono::{DateTime, Utc};
use mainframe_adapter_api::SessionSink;
use mainframe_types::{
    adapter::{MessageMetadata, SessionOptions},
    chat::{ChatMessage, ChatMessageType as Role, MessageContent as Block},
    content::LeafContent,
    transcript_presentation::TURN_GROUP_KEY,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

fn said(update: &Value) -> Option<DateTime<Utc>> {
    DateTime::from_timestamp_millis(update["_meta"]["agentTimestampMs"].as_i64()?)
}

pub struct Stream {
    pub live: bool,
    pub session: Option<String>,
    chat: String,
    pub history: Vec<ChatMessage>,
    text: String,
    chunk: String,
    id: String,
    calls: HashMap<String, Call>,
    finished: HashSet<String>,
    /// A call that has said nothing of its arguments, while nothing else has happened since.
    waiting: Option<String>,
    /// The turn was cancelled: a call that fails from here on was stopped.
    pub stopping: bool,
    /// The mode the agent last said it is in.
    pub mode: Option<String>,
    windows: HashMap<String, i64>,
    /// Changes when the agent starts a turn by itself, so its reply stands apart.
    group: String,
    /// When the message now being replayed was first said, if the agent tells.
    said: Option<DateTime<Utc>>,
    withheld: &'static [&'static str],
}

impl Stream {
    pub fn new(options: &SessionOptions, withheld: &'static [&'static str]) -> Self {
        Self {
            live: false,
            session: options.chat_id.clone(),
            chat: options.mainframe_chat_id.clone(),
            history: vec![],
            text: String::new(),
            chunk: String::new(),
            id: nanoid::nanoid!(),
            calls: HashMap::new(),
            finished: HashSet::new(),
            waiting: None,
            stopping: false,
            mode: None,
            windows: HashMap::new(),
            group: nanoid::nanoid!(),
            said: None,
            withheld,
        }
    }
    pub fn accepts(&self, p: &Value) -> bool {
        self.live && self.session.is_some() && self.session.as_deref() == p["sessionId"].as_str()
    }
    pub fn update(&mut self, p: &Value, sink: Option<&dyn SessionSink>) {
        let u = &p["update"];
        if u["sessionUpdate"] == "available_commands_update" {
            return self.commands(p, sink);
        }
        if self.session.is_none() || self.session.as_deref() != p["sessionId"].as_str() {
            return;
        }
        let sink = sink.filter(|_| self.live);
        match u["sessionUpdate"].as_str() {
            Some(kind @ ("agent_message_chunk" | "agent_thought_chunk" | "user_message_chunk")) => {
                let hidden = u["_meta"]["hideFromScrollback"] == true;
                if kind == "user_message_chunk" && hidden {
                    self.flush(sink);
                    self.group = nanoid::nanoid!();
                    return;
                }
                if kind == "user_message_chunk" && self.live {
                    return;
                }
                self.chunk(kind, &u["content"], sink);
                self.said = said(p);
            }
            Some("tool_call" | "tool_call_update") => {
                self.flush_text(sink);
                self.said = said(p);
                self.tool(u, sink);
            }
            Some("usage_update") => usage::report(sink, u["used"].as_i64(), u["size"].as_i64()),
            Some("current_mode_update") => {
                self.mode = u["currentModeId"].as_str().map(String::from);
            }
            Some("plan") => {
                if let Some(s) = sink {
                    s.on_todo_update(crate::plan::todos(&u["entries"]));
                }
            }
            _ => {}
        }
    }

    pub fn plans(&self) -> bool {
        self.mode.as_deref() == Some("plan")
    }

    /// Agents advertise commands during setup, before its reply names the session.
    fn commands(&self, p: &Value, sink: Option<&dyn SessionSink>) {
        let ours = self
            .session
            .as_deref()
            .is_none_or(|session| p["sessionId"].as_str() == Some(session));
        if let (true, Some(s)) = (ours, sink) {
            let mut commands = crate::commands::provider_commands(&p["update"]);
            commands.retain(|c| !self.withheld.contains(&c.name.as_str()));
            s.on_available_commands(commands);
        }
    }
    fn chunk(&mut self, kind: &str, c: &Value, sink: Option<&dyn SessionSink>) {
        self.show_waiting(sink);
        if kind != self.chunk {
            self.flush(sink);
            self.chunk = kind.into()
        }
        if c["type"] == "text"
            && let Some(text) = c["text"].as_str()
        {
            self.text.push_str(text);
            if let Some(s) = sink {
                let text = vec![self.block(self.text.clone())];
                s.on_message_partial_in_group(&self.id, text, &self.group);
            }
        } else if c["type"] == "image"
            && let (Some(mime), Some(data)) = (c["mimeType"].as_str(), c["data"].as_str())
        {
            self.flush(sink);
            self.emit(
                self.role(),
                Block::Leaf(LeafContent::Image {
                    media_type: mime.into(),
                    data: data.to_owned().into(),
                    parent_tool_use_id: None,
                }),
                sink,
            );
        }
    }
    fn role(&self) -> Role {
        if self.chunk == "user_message_chunk" {
            Role::User
        } else {
            Role::Assistant
        }
    }
    fn block(&self, text: String) -> Block {
        Block::Leaf(if self.chunk == "agent_thought_chunk" {
            LeafContent::Thinking {
                thinking: text,
                parent_tool_use_id: None,
            }
        } else {
            LeafContent::Text {
                text,
                parent_tool_use_id: None,
            }
        })
    }
    pub fn flush(&mut self, sink: Option<&dyn SessionSink>) {
        self.flush_text(sink);
        self.show_waiting(sink);
    }
    fn flush_text(&mut self, sink: Option<&dyn SessionSink>) {
        if self.text.is_empty() {
            return;
        }
        let text = std::mem::take(&mut self.text);
        self.emit(self.role(), self.block(text), sink);
    }
    fn emit(&mut self, role: Role, block: Block, sink: Option<&dyn SessionSink>) {
        let id = std::mem::replace(&mut self.id, nanoid::nanoid!());
        if let Some(s) = sink {
            if role == Role::ToolResult {
                s.on_tool_result(vec![block], Some(id))
            } else {
                s.on_message(
                    vec![block],
                    Some(MessageMetadata {
                        vendor_id: Some(id),
                        turn_group: Some(self.group.clone()),
                        ..Default::default()
                    }),
                )
            }
        } else if !self.live {
            let i = self.history.len();
            self.history.push(ChatMessage {
                id: format!("acp-{}-{i}", self.session.as_deref().unwrap_or_default()),
                chat_id: self.chat.clone(),
                r#type: role,
                content: vec![block],
                timestamp: self.said.unwrap_or_else(Utc::now).to_rfc3339(),
                metadata: Some([(TURN_GROUP_KEY.into(), self.group.clone().into())].into()),
            });
        }
    }

    fn tool(&mut self, u: &Value, sink: Option<&dyn SessionSink>) {
        let Some(id) = u["toolCallId"].as_str() else {
            return;
        };
        if self.finished.contains(id) {
            return;
        }
        if self.waiting.as_deref() != Some(id) {
            self.show_waiting(sink);
        }
        let call = self.calls.entry(id.into()).or_default();
        call.merge(u);
        if call.ready() {
            self.show(id, sink);
        } else if !call.shown() {
            self.waiting = Some(id.into());
        }
        self.finish(id, sink);
    }

    fn show_waiting(&mut self, sink: Option<&dyn SessionSink>) {
        if let Some(id) = self.waiting.take() {
            self.show(&id, sink);
        }
    }
    fn show(&mut self, id: &str, sink: Option<&dyn SessionSink>) {
        if self.waiting.as_deref() == Some(id) {
            self.waiting = None;
        }
        let Some(call) = self.calls.get_mut(id).filter(|c| !c.shown()) else {
            return;
        };
        let block = call.tool_use(id);
        self.emit(Role::Assistant, block, sink);
    }
    fn finish(&mut self, id: &str, sink: Option<&dyn SessionSink>) {
        if !self
            .calls
            .get(id)
            .is_some_and(|c| c.shown() && c.finished())
        {
            return;
        }
        if let Some(call) = self.calls.remove(id) {
            self.finished.insert(id.into());
            self.emit(Role::ToolResult, call.result(id, self.stopping), sink);
        }
    }

    /// A call the agent asks about: shown before the question, in the shape the question names.
    pub fn gate(&mut self, tool: &Value, sink: Option<&dyn SessionSink>) -> Option<Shape> {
        let id = tool["toolCallId"].as_str()?;
        if self.finished.contains(id) {
            return None;
        }
        self.flush_text(sink);
        if self.waiting.as_deref() != Some(id) {
            self.show_waiting(sink);
        }
        let call = self.calls.entry(id.into()).or_default();
        call.merge(tool);
        let shape = call.shape();
        self.show(id, sink);
        self.finish(id, sink);
        Some(shape)
    }
    /// The user refused the call: what the agent reports next is a refusal, not a failure.
    pub fn deny(&mut self, id: &str) {
        if let Some(call) = self.calls.get_mut(id) {
            call.denied = true;
        }
    }
    pub fn answer(&mut self, id: &str, answer: String) {
        if let Some(call) = self.calls.get_mut(id) {
            call.answer = Some(answer);
        }
    }
    pub fn end_turn(&mut self, sink: Option<&dyn SessionSink>) {
        self.flush(sink);
        self.stopping = false;
    }
}
