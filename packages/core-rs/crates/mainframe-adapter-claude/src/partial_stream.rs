use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::MessageMetadata;
use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;

use crate::session::ClaudeSession;
const PARTIAL_EMIT_INTERVAL_MS: i64 = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PartialBlockKind {
    Text,
    Thinking,
}

#[derive(Debug, Clone)]
pub struct PartialBlock {
    pub kind: PartialBlockKind,
    pub text: String,
}
#[derive(Debug)]
pub struct PartialMessageState {
    pub api_message_id: Option<String>,
    pub block: Option<PartialBlock>,
    pub last_emit_ms: Option<i64>,
    pub emit_interval_ms: i64,
}

impl Default for PartialMessageState {
    fn default() -> Self {
        Self {
            api_message_id: None,
            block: None,
            last_emit_ms: None,
            emit_interval_ms: PARTIAL_EMIT_INTERVAL_MS,
        }
    }
}

impl PartialMessageState {
    pub fn clear(&mut self) {
        self.api_message_id = None;
        self.block = None;
        self.last_emit_ms = None;
    }
    pub(crate) fn clear_block(&mut self) {
        self.block = None;
    }
}
fn emit_due(last: Option<i64>, interval_ms: i64, now_ms: i64) -> bool {
    last.is_none_or(|last| now_ms - last >= interval_ms)
}

use mainframe_types::time::now_ms;

fn leaf_for(kind: PartialBlockKind, text: String) -> MessageContent {
    match kind {
        PartialBlockKind::Text => MessageContent::Leaf(LeafContent::Text {
            text,
            parent_tool_use_id: None,
        }),
        PartialBlockKind::Thinking => MessageContent::Leaf(LeafContent::Thinking {
            thinking: text,
            parent_tool_use_id: None,
        }),
    }
}

pub(crate) fn handle_stream_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    if event
        .get("parent_tool_use_id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .is_some()
    {
        return;
    }
    let Some(inner) = event.get("event") else {
        return;
    };

    let mut guard = session.state.lock_recover();
    let id = if inner.get("type").and_then(Value::as_str) == Some("message_start") {
        inner
            .get("message")
            .and_then(|m| m.get("id"))
            .and_then(Value::as_str)
            .map(str::to_string)
    } else {
        guard.partial.api_message_id.clone()
    };
    let stop = inner
        .get("delta")
        .and_then(|d| d.get("stop_reason"))
        .and_then(Value::as_str);
    let context = id.as_deref().and_then(|id| {
        guard
            .presentation
            .observe(event, Some(id), None, stop, sink)
    });
    let partial = &mut guard.partial;

    let emit = update_partial(partial, inner);
    let mut metadata = MessageMetadata::default();
    if emit.is_some() {
        guard.presentation.stamp_prompt(&mut metadata);
    }

    drop(guard);
    if let Some((message_id, kind, text)) = emit {
        let content = vec![leaf_for(kind, text)];
        if let Some(context) = context {
            sink.on_message_partial_with_presentation(
                &message_id,
                content,
                Some(metadata),
                context,
            );
        } else {
            sink.on_message_partial(&message_id, content);
        }
    }
}
fn accumulate_delta(
    partial: &mut PartialMessageState,
    inner: &Value,
) -> Option<(String, PartialBlockKind, String)> {
    let delta = inner.get("delta")?;
    let piece = match delta.get("type").and_then(Value::as_str) {
        Some("text_delta") => delta.get("text").and_then(Value::as_str)?,
        Some("thinking_delta") => delta.get("thinking").and_then(Value::as_str)?,
        _ => return None,
    };
    let message_id = partial.api_message_id.clone()?;
    let block = partial.block.as_mut()?;
    block.text.push_str(piece);
    if block.text.is_empty() {
        return None;
    }
    let now = now_ms();
    if !emit_due(partial.last_emit_ms, partial.emit_interval_ms, now) {
        return None;
    }
    partial.last_emit_ms = Some(now);
    let block = partial.block.as_ref()?;
    Some((message_id, block.kind, block.text.clone()))
}

#[cfg(test)]
#[path = "partial_stream_tests.rs"]
mod tests;

fn update_partial(
    partial: &mut PartialMessageState,
    inner: &Value,
) -> Option<(String, PartialBlockKind, String)> {
    match inner.get("type").and_then(Value::as_str) {
        Some("message_start") => {
            partial.clear();
            partial.api_message_id = inner
                .get("message")
                .and_then(|m| m.get("id"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            None
        }
        Some("content_block_start") => {
            let kind = match inner
                .get("content_block")
                .and_then(|b| b.get("type"))
                .and_then(Value::as_str)
            {
                Some("text") => Some(PartialBlockKind::Text),
                Some("thinking") => Some(PartialBlockKind::Thinking),
                _ => None,
            };
            partial.block = kind.map(|kind| PartialBlock {
                kind,
                text: String::new(),
            });
            None
        }
        Some("content_block_delta") => accumulate_delta(partial, inner),
        Some("content_block_stop") | Some("message_delta") => {
            partial.clear_block();
            None
        }
        Some("message_stop") => {
            partial.clear();
            None
        }
        _ => None,
    }
}
