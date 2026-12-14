//! A prompt's content blocks as its user message keeps them: text and
//! resource links, in block order. The agent reads them as one text
//! ([`mainframe_types::content::prompt_text`]). A link is never fetched.

use mainframe_types::acp::jsonrpc::JsonRpcErrorObject;
use mainframe_types::content::LeafContent;
use serde_json::Value;

use crate::rpc::invalid_params;

/// `blocks` as the user message keeps them: adjacent text joined, empty text
/// dropped, every link in place.
pub(super) fn parse(blocks: &[Value]) -> Result<Vec<LeafContent>, JsonRpcErrorObject> {
    let mut content: Vec<LeafContent> = Vec::new();
    for (index, block) in blocks.iter().enumerate() {
        let read = Fields { block, index };
        let kind = read.string("type");
        match kind.ok_or_else(|| read.missing("a content block", "type"))? {
            "text" => {
                let text = read.string("text");
                push_text(
                    &mut content,
                    text.ok_or_else(|| read.missing("text", "text"))?,
                );
            }
            "resource_link" => content.push(link(&read)?),
            kind @ ("image" | "audio" | "resource") => {
                return Err(invalid_params(&format!(
                    "prompt[{index}]: {kind} content is not supported; send text and resource_link blocks"
                )));
            }
            kind => {
                return Err(invalid_params(&format!(
                    "prompt[{index}]: unknown content type \"{kind}\""
                )));
            }
        }
    }
    Ok(content)
}

fn push_text(content: &mut Vec<LeafContent>, text: &str) {
    if text.is_empty() {
        return;
    }
    if let Some(LeafContent::Text { text: tail, .. }) = content.last_mut() {
        tail.push_str(text);
        return;
    }
    content.push(LeafContent::Text {
        text: text.to_owned(),
        parent_tool_use_id: None,
    });
}

fn link(read: &Fields<'_>) -> Result<LeafContent, JsonRpcErrorObject> {
    let required = |name| {
        read.string(name)
            .map(str::to_owned)
            .ok_or_else(|| read.missing("resource_link", name))
    };
    let optional = |name| {
        read.optional_string(name)
            .map(|value| value.map(str::to_owned))
    };
    Ok(LeafContent::ResourceLink {
        uri: required("uri")?,
        name: required("name")?,
        title: optional("title")?,
        description: optional("description")?,
        mime_type: optional("mimeType")?,
        size: read.optional_size()?,
        parent_tool_use_id: None,
    })
}

struct Fields<'a> {
    block: &'a Value,
    index: usize,
}

impl<'a> Fields<'a> {
    fn string(&self, name: &str) -> Option<&'a str> {
        self.block.get(name).and_then(Value::as_str)
    }

    fn missing(&self, kind: &str, name: &str) -> JsonRpcErrorObject {
        invalid_params(&format!(
            "prompt[{}]: {kind} needs a string \"{name}\"",
            self.index
        ))
    }

    /// Absent and `null` read as none; any other non-string is invalid.
    fn optional_string(&self, name: &str) -> Result<Option<&'a str>, JsonRpcErrorObject> {
        match self.block.get(name) {
            None | Some(Value::Null) => Ok(None),
            Some(Value::String(value)) => Ok(Some(value)),
            Some(_) => Err(invalid_params(&format!(
                "prompt[{}]: resource_link \"{name}\" must be a string",
                self.index
            ))),
        }
    }

    fn optional_size(&self) -> Result<Option<u64>, JsonRpcErrorObject> {
        match self.block.get("size") {
            None | Some(Value::Null) => Ok(None),
            Some(size) => size.as_u64().map(Some).ok_or_else(|| {
                invalid_params(&format!(
                    "prompt[{}]: resource_link \"size\" must be a non-negative integer",
                    self.index
                ))
            }),
        }
    }
}
