//! `chat_read`'s item model: one item per cached `ChatMessage`, rendered as
//! bounded text, plus the opaque `<position>:<messageId>` cursor.

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;
use serde::Serialize;

use crate::errors::cap_chars;
use crate::policy::RESULT_BUDGET_BYTES;
use crate::state::is_agent_message;

pub(super) const MESSAGE_ID_MAX: usize = 200;
const CURSOR_BYTES: usize = 20 + 1 + 4 * MESSAGE_ID_MAX;
pub(super) const CURSOR_MAX: usize = (CURSOR_BYTES * 4).div_ceil(3);
const ENVELOPE_BYTES: usize = CURSOR_MAX + 256;
pub(super) const ITEM_BUDGET: usize = RESULT_BUDGET_BYTES - ENVELOPE_BYTES;

const TOOL_INPUT_SUMMARY_CHARS: usize = 200;

pub struct Item {
    pub position: usize,
    pub message_id: String,
    pub role: &'static str,
    pub origin: &'static str,
    pub tool_name: Option<String>,
    pub text: String,
    pub timestamp: String,
}

/// The item for `messages[position]`, or `None` when the view skips it
/// (`messages` keeps only user and assistant text).
pub fn to_item(position: usize, msg: &ChatMessage, activity: bool) -> Option<Item> {
    let role = match msg.r#type {
        ChatMessageType::User => "user",
        ChatMessageType::Assistant => "assistant",
        ChatMessageType::ToolUse | ChatMessageType::ToolResult => "tool",
        ChatMessageType::Permission => "permission",
        ChatMessageType::System => "system",
        ChatMessageType::Error => "error",
    };
    let conversational = matches!(role, "user" | "assistant");
    if !activity && !conversational {
        return None;
    }
    let mut parts = Vec::new();
    let mut tool_name = None;
    for block in &msg.content {
        if let Some((part, name)) = render_block(block, activity) {
            if tool_name.is_none() {
                tool_name = name;
            }
            parts.push(part);
        }
    }
    let text = parts.join("\n");
    if text.trim().is_empty() {
        return None;
    }
    let origin = match role {
        "user" if is_agent_message(&text) => "agent",
        "user" => "human",
        "assistant" | "tool" => "provider",
        _ => "mainframe",
    };
    Some(Item {
        position,
        message_id: msg.id.clone(),
        role,
        origin,
        tool_name,
        text,
        timestamp: msg.timestamp.clone(),
    })
}

fn render_block(block: &MessageContent, activity: bool) -> Option<(String, Option<String>)> {
    match block {
        MessageContent::Leaf(LeafContent::Text { text, .. }) => Some((text.clone(), None)),
        MessageContent::Leaf(_) => None,
        MessageContent::Node(node) if activity => render_node(node),
        MessageContent::Node(_) => None,
    }
}

fn render_node(node: &MessageContentNode) -> Option<(String, Option<String>)> {
    match node {
        MessageContentNode::ToolUse { name, input, .. } => {
            let input = serde_json::to_string(input).unwrap_or_default();
            let summary = cap_chars(&input, TOOL_INPUT_SUMMARY_CHARS);
            Some((format!("[tool call {name}] {summary}"), Some(name.clone())))
        }
        MessageContentNode::ToolResult {
            content, is_error, ..
        } => {
            let label = if *is_error {
                "[tool error]"
            } else {
                "[tool result]"
            };
            Some((format!("{label} {content}"), None))
        }
        MessageContentNode::PermissionRequest { request, .. } => Some((
            format!("[permission request {}]", request.tool_name),
            Some(request.tool_name.clone()),
        )),
        MessageContentNode::Error { message, .. } => Some((message.clone(), None)),
        MessageContentNode::Compaction { .. } => Some(("[context compacted]".into(), None)),
        MessageContentNode::ProviderSwitch { marker } => Some((
            format!(
                "[switched from {} to {}]",
                marker.from_adapter_name, marker.to_adapter_name
            ),
            None,
        )),
    }
}

/// An [`Item`] as a tool result carries it: its text bounded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedItem {
    pub position: usize,
    pub message_id: String,
    pub role: &'static str,
    pub origin: &'static str,
    pub tool_name: Option<String>,
    pub text: String,
    pub text_truncated: bool,
    pub next_text_offset: Option<usize>,
    pub timestamp: String,
}

impl RenderedItem {
    /// Bytes this item adds to a result.
    #[must_use]
    pub fn size(&self) -> usize {
        serde_json::to_string(self).map_or(0, |json| json.len())
    }
}

/// Renders `item` from char `offset`, cut to `max_chars`.
#[must_use]
pub fn render(item: &Item, offset: usize, max_chars: usize) -> RenderedItem {
    render_with_budget(item, offset, max_chars, ITEM_BUDGET)
}

pub(super) fn render_with_budget(
    item: &Item,
    offset: usize,
    max_chars: usize,
    budget: usize,
) -> RenderedItem {
    let mut rendered = RenderedItem {
        position: item.position,
        message_id: item.message_id.clone(),
        role: item.role,
        origin: item.origin,
        tool_name: item.tool_name.clone(),
        text: String::new(),
        text_truncated: false,
        // Reserve the widest possible offset before adding text.
        next_text_offset: Some(usize::MAX),
        timestamp: item.timestamp.clone(),
    };
    let mut remaining = budget.saturating_sub(rendered.size());
    rendered.next_text_offset = None;
    for (count, ch) in item.text.chars().skip(offset).enumerate() {
        let bytes = json_char_bytes(ch);
        if count == max_chars || bytes > remaining {
            rendered.text_truncated = true;
            rendered.next_text_offset = Some(offset + count);
            break;
        }
        remaining -= bytes;
        rendered.text.push(ch);
    }
    rendered
}

fn json_char_bytes(ch: char) -> usize {
    match ch {
        '"' | '\\' | '\n' | '\r' | '\t' | '\u{08}' | '\u{0c}' => 2,
        '\u{00}'..='\u{1f}' => 6,
        _ => ch.len_utf8(),
    }
}

pub(super) fn encode_cursor(position: usize, message_id: &str) -> String {
    URL_SAFE_NO_PAD.encode(format!("{position}:{message_id}"))
}

pub(super) fn decode_cursor(cursor: &str) -> Option<(usize, String)> {
    let raw = URL_SAFE_NO_PAD.decode(cursor).ok()?;
    let raw = String::from_utf8(raw).ok()?;
    let (position, id) = raw.split_once(':')?;
    Some((position.parse().ok()?, id.to_string()))
}

/// The position a cursor points at now: its recorded position when the id
/// still sits there, else wherever the id moved (a cancelled queued message
/// or a rewind shifts positions), else `None`.
pub(super) fn locate(messages: &[ChatMessage], position: usize, id: &str) -> Option<usize> {
    if messages.get(position).is_some_and(|m| m.id == id) {
        return Some(position);
    }
    messages.iter().position(|m| m.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_provider_switch_reads_as_a_one_line_marker() {
        let marker = mainframe_types::segment::ProviderSwitchMarker {
            moved: None,
            segment_id: "seg-2".into(),
            kind: mainframe_types::segment::SegmentKind::ProviderSwitch,
            from_adapter_id: "claude".into(),
            to_adapter_id: "codex".into(),
            from_adapter_name: "Claude".into(),
            to_adapter_name: "Codex".into(),
            to_model: None,
            resumed: false,
            previous: Default::default(),
            handoff: None,
        };
        let block = MessageContent::Node(MessageContentNode::ProviderSwitch { marker });

        assert_eq!(
            render_block(&block, true),
            Some(("[switched from Claude to Codex]".to_string(), None))
        );
        assert_eq!(render_block(&block, false), None);
    }
}
