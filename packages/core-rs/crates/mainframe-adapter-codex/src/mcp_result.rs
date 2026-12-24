//! A completed MCP call's result block, shared by the live stream and history
//! reload: its text as plain text, its pictures as images.

use mainframe_types::chat::{MessageContent, MessageContentNode};
use mainframe_types::content::ToolResultImage;
use serde_json::Value;

use crate::history::tool_result_block;
use crate::item_types::McpToolCallItem;

pub(crate) fn mcp_result_block(call: &McpToolCallItem) -> MessageContent {
    let (text, pictures) = match (&call.error, &call.result) {
        (Some(error), _) => (error.message.clone(), Vec::new()),
        (None, Some(result)) => read_content(&result.content),
        (None, None) => Default::default(),
    };
    let mut block = tool_result_block(&call.id, &text, call.error.is_some(), None);
    if let MessageContent::Node(MessageContentNode::ToolResult { images, .. }) = &mut block {
        *images = pictures;
    }
    block
}

/// `content` is the MCP block array, or the bare output text a child thread's
/// rollout keeps.
fn read_content(content: &Value) -> (String, Vec<ToolResultImage>) {
    let blocks: &[Value] = match content {
        Value::Null => &[],
        Value::Array(blocks) => blocks.as_slice(),
        other => std::slice::from_ref(other),
    };
    let mut texts = Vec::new();
    let mut images = Vec::new();
    for block in blocks {
        if let Some(image) = image(block) {
            images.push(image);
        } else if let Some(text) = block.as_str().or_else(|| block["text"].as_str()) {
            texts.push(text.to_owned());
        } else {
            texts.push(block.to_string());
        }
    }
    (texts.join("\n"), images)
}

fn image(block: &Value) -> Option<ToolResultImage> {
    if block["type"] != "image" {
        return None;
    }
    Some(ToolResultImage {
        media_type: block["mimeType"].as_str()?.to_owned(),
        data: block["data"].as_str()?.into(),
        uri: None,
    })
}
