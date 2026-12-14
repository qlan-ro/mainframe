use mainframe_adapter_api::SessionSink;
use mainframe_types::{
    adapter::{ContextUsage, MessageMetadata, SessionOptions},
    chat::{
        ChatMessage, ChatMessageType as Role, MessageContent as Block, MessageContentNode as Node,
    },
    content::LeafContent,
};
use serde_json::Value;
use std::collections::HashMap;

pub struct Stream {
    pub live: bool,
    pub session: Option<String>,
    chat: String,
    pub history: Vec<ChatMessage>,
    text: String,
    chunk: String,
    id: String,
    tools: HashMap<String, String>,
}

impl Stream {
    pub fn new(options: &SessionOptions) -> Self {
        Self {
            live: false,
            session: options.chat_id.clone(),
            chat: options.mainframe_chat_id.clone(),
            history: vec![],
            text: String::new(),
            chunk: String::new(),
            id: nanoid::nanoid!(),
            tools: HashMap::new(),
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
                if kind == "user_message_chunk" && self.live {
                    return;
                }
                self.chunk(kind, &u["content"], sink);
            }
            Some("tool_call" | "tool_call_update") => {
                self.flush(sink);
                self.tool(u, sink);
            }
            Some("usage_update") => {
                if let (Some(s), Some(used), Some(size)) =
                    (sink, u["used"].as_i64(), u["size"].as_i64())
                    && size > 0
                {
                    s.on_context_usage(ContextUsage {
                        percentage: 100. * used as f64 / size as f64,
                        total_tokens: used,
                        max_tokens: size,
                        breakdown: None,
                    });
                }
            }
            Some("plan") => {
                if let Some(s) = sink {
                    s.on_todo_update(crate::plan::todos(&u["entries"]));
                }
            }
            _ => {}
        }
    }

    /// Agents advertise commands during setup, before its reply names the session.
    fn commands(&self, p: &Value, sink: Option<&dyn SessionSink>) {
        let ours = self
            .session
            .as_deref()
            .is_none_or(|session| p["sessionId"].as_str() == Some(session));
        if let (true, Some(s)) = (ours, sink) {
            s.on_available_commands(crate::commands::provider_commands(&p["update"]));
        }
    }
    fn chunk(&mut self, kind: &str, c: &Value, sink: Option<&dyn SessionSink>) {
        if kind != self.chunk {
            self.flush(sink);
            self.chunk = kind.into()
        }
        if c["type"] == "text"
            && let Some(text) = c["text"].as_str()
        {
            self.text.push_str(text);
            if let Some(s) = sink {
                s.on_message_partial(&self.id, vec![self.block(self.text.clone())]);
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
                timestamp: chrono::Utc::now().to_rfc3339(),
                metadata: None,
            });
        }
    }

    fn tool(&mut self, u: &Value, sink: Option<&dyn SessionSink>) {
        let Some(id) = u["toolCallId"].as_str() else {
            return;
        };
        if !self.tools.contains_key(id) {
            let name = u["title"]
                .as_str()
                .or(u["kind"].as_str())
                .unwrap_or("Tool")
                .into();
            let input = serde_json::from_value(u["rawInput"].clone()).unwrap_or_default();
            self.emit(
                Role::Assistant,
                Block::Node(Node::ToolUse {
                    id: id.into(),
                    name,
                    input,
                    timing: None,
                    command_execution: None,
                    parent_tool_use_id: None,
                }),
                sink,
            );
            self.tools.insert(id.into(), String::new());
        }
        let output = tool_output(u);
        if !output.is_empty() {
            self.tools.insert(id.into(), output);
        }
        if let Some(status @ ("completed" | "failed" | "cancelled")) = u["status"].as_str() {
            let content = self.tools.remove(id).unwrap_or_default();
            self.emit(
                Role::ToolResult,
                Block::Node(Node::ToolResult {
                    tool_use_id: id.into(),
                    content,
                    is_error: status == "failed",
                    denied: false,
                    interrupted: status == "cancelled",
                    structured_patch: None,
                    original_file: None,
                    modified_file: None,
                    images: vec![],
                    parent_tool_use_id: None,
                }),
                sink,
            );
        }
    }
}

fn tool_output(u: &Value) -> String {
    let chunks: Vec<_> = u["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| match c["type"].as_str()? {
            "content" => c["content"]["text"].as_str().map(String::from),
            "diff" => Some(format!(
                "{}\n{}",
                c["path"].as_str()?,
                c["newText"].as_str()?
            )),
            _ => None,
        })
        .collect();
    if !chunks.is_empty() {
        return chunks.join("\n");
    }
    match &u["rawOutput"] {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}
