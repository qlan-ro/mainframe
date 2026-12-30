//! `LeafContent` is the set of leaf content variants shared verbatim between the
//! transcript-form `MessageContent` (`chat.rs`) and the UI-render-form
//! `DisplayContent` (`display.rs`). Factoring them here keeps the two unions in
//! lockstep, exactly as the TS source does. `parentToolUseId` tags a block as
//! originating from a subagent stream event.

use serde::{Deserialize, Serialize};

use crate::shared_str::SharedStr;

/// Leaf content variants shared between `MessageContent` and `DisplayContent`.
///
/// Internally tagged on `type`; every variant carries an optional
/// `parentToolUseId` (omitted when absent).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum LeafContent {
    Text {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },
    Thinking {
        thinking: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },
    Image {
        media_type: String,
        /// Base64 payload, shared by every copy of the block (see
        /// [`crate::shared_str`]).
        data: SharedStr,
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },
    SkillLoaded {
        skill_name: String,
        path: String,
        content: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },
    /// A resource the user pointed at (ACP `resource_link`). Never fetched:
    /// the agent reads it as a Markdown link ([`prompt_text`]).
    ResourceLink {
        uri: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        description: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mime_type: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        size: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },
}

impl LeafContent {
    pub fn parent_tool_use_id_mut(&mut self) -> &mut Option<String> {
        match self {
            Self::Text {
                parent_tool_use_id, ..
            }
            | Self::Thinking {
                parent_tool_use_id, ..
            }
            | Self::Image {
                parent_tool_use_id, ..
            }
            | Self::SkillLoaded {
                parent_tool_use_id, ..
            }
            | Self::ResourceLink {
                parent_tool_use_id, ..
            } => parent_tool_use_id,
        }
    }
}

/// The one text an agent reads for a typed prompt's text and resource link
/// blocks, in order. Adjacent text joins without a separator; a link becomes
/// a Markdown link, spaced from a word directly before or after it.
pub fn prompt_text(blocks: &[LeafContent]) -> String {
    let mut out = String::new();
    let mut after_link = false;
    for block in blocks {
        match block {
            LeafContent::Text { text, .. } if !text.is_empty() => {
                if after_link && text.starts_with(char::is_alphanumeric) {
                    out.push(' ');
                }
                out.push_str(text);
                after_link = false;
            }
            LeafContent::ResourceLink {
                uri, name, title, ..
            } => {
                if after_link || out.ends_with(char::is_alphanumeric) {
                    out.push(' ');
                }
                out.push_str(&markdown_link(title.as_deref().unwrap_or(name), uri));
                after_link = true;
            }
            _ => {}
        }
    }
    out
}

/// `[label](uri)`, escaped so any label and URI stay one link.
pub fn markdown_link(label: &str, uri: &str) -> String {
    let mut out = String::from("[");
    for c in label.chars() {
        if matches!(c, '\\' | '[' | ']') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push_str("](");
    if uri.contains(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '<' | '>')) {
        out.push('<');
        for c in uri.chars() {
            if matches!(c, '\\' | '<' | '>') {
                out.push('\\');
            }
            out.push(c);
        }
        out.push('>');
    } else {
        out.push_str(uri);
    }
    out.push(')');
    out
}

/// The only image formats the Claude API and the Codex CLI (checked on 0.144.3) accept in a prompt.
const PROMPT_IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/gif", "image/webp"];

pub fn is_prompt_image_type(media_type: &str) -> bool {
    let base = media_type.split(';').next().unwrap_or("").trim();
    PROMPT_IMAGE_TYPES
        .iter()
        .any(|accepted| accepted.eq_ignore_ascii_case(base))
}

/// One base64-encoded image carried on a `tool_result`, in the
/// order the CLI's `content` array presented it. Shared between the
/// transcript-form `MessageContentNode::ToolResult` (`chat.rs`) and the
/// UI-render-form `ToolCallResult` (`display.rs`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolResultImage {
    pub media_type: String,
    /// Base64 payload, shared by every copy of the block.
    pub data: SharedStr,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
}
