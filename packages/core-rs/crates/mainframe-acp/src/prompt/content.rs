//! A prompt's content blocks as the one text the agent receives, in block
//! order. Adjacent text joins without a separator. A resource link becomes a
//! Markdown link, spaced from a word directly before or after it, and is
//! never fetched.

use mainframe_types::acp::jsonrpc::JsonRpcErrorObject;
use serde_json::Value;

use crate::rpc::invalid_params;

pub(super) fn render(blocks: &[Value]) -> Result<String, JsonRpcErrorObject> {
    let mut text = Text::default();
    for (index, block) in blocks.iter().enumerate() {
        let field = |name: &str| block.get(name).and_then(Value::as_str);
        let missing = |kind: &str, name: &str| {
            invalid_params(&format!(
                "prompt[{index}]: {kind} needs a string \"{name}\""
            ))
        };
        match field("type") {
            Some("text") => text.push_text(field("text").ok_or_else(|| missing("text", "text"))?),
            Some("resource_link") => {
                let uri = field("uri").ok_or_else(|| missing("resource_link", "uri"))?;
                let name = field("name").ok_or_else(|| missing("resource_link", "name"))?;
                text.push_link(field("title").unwrap_or(name), uri);
            }
            Some(kind @ ("image" | "audio" | "resource")) => {
                return Err(invalid_params(&format!(
                    "prompt[{index}]: {kind} content is not supported; send text and resource_link blocks"
                )));
            }
            Some(kind) => {
                return Err(invalid_params(&format!(
                    "prompt[{index}]: unknown content type \"{kind}\""
                )));
            }
            None => return Err(missing("a content block", "type")),
        }
    }
    Ok(text.out)
}

#[derive(Default)]
struct Text {
    out: String,
    after_link: bool,
}

impl Text {
    fn push_text(&mut self, text: &str) {
        if text.is_empty() {
            return;
        }
        if self.after_link && text.starts_with(char::is_alphanumeric) {
            self.out.push(' ');
        }
        self.out.push_str(text);
        self.after_link = false;
    }

    fn push_link(&mut self, label: &str, uri: &str) {
        if self.after_link || self.out.ends_with(char::is_alphanumeric) {
            self.out.push(' ');
        }
        self.out.extend(["[", label, "](", uri, ")"]);
        self.after_link = true;
    }
}
