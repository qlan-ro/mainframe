//! Takes what a look at the screen showed out of a transcript record before
//! anything reads it. Only our own computer tools are meant: another tool's
//! result that starts with the same words is left alone.

use std::borrow::Cow;
use std::collections::HashMap;

use mainframe_types::computer::{
    COMPUTER_ROW_MARK, computer_row, is_private_computer_tool, wrapped_computer_row,
};
use serde_json::Value;

use crate::history_tool_result::js_truthy;

/// The tool calls one reader has met, and whether each is a computer tool's.
#[derive(Debug, Default, Clone)]
pub(crate) struct ToolCalls(HashMap<String, bool>);

impl ToolCalls {
    /// `record`, live or from a transcript, with each computer result cut down
    /// to its row. Records have to come in order.
    pub(crate) fn screen<'a>(&mut self, record: &'a Value) -> Cow<'a, Value> {
        let blocks = record.pointer("/message/content").and_then(Value::as_array);
        let mut rows = Vec::new();
        for (index, block) in blocks.into_iter().flatten().enumerate() {
            match block["type"].as_str() {
                Some("tool_use") => self.observe(block),
                Some("tool_result") => rows.extend(self.row(block).map(|row| (index, row))),
                _ => {}
            }
        }
        if rows.is_empty() {
            return Cow::Borrowed(record);
        }
        let mut record = record.clone();
        for (index, row) in rows {
            record["message"]["content"][index]["content"] = Value::String(row);
        }
        if let Some(record) = record.as_object_mut() {
            record.remove("toolUseResult");
            record.remove("tool_use_result");
        }
        Cow::Owned(record)
    }

    fn observe(&mut self, block: &Value) {
        if let (Some(id), Some(name)) = (block["id"].as_str(), block["name"].as_str()) {
            let private = is_private_computer_tool(name);
            self.0.insert(id.to_owned(), private);
        }
    }

    fn row(&self, block: &Value) -> Option<String> {
        let id = block["tool_use_id"].as_str().unwrap_or_default();
        let text = texts(&block["content"]);
        match self.0.get(id) {
            Some(false) => None,
            // The CLI's own refusal, which later steps have to recognize.
            Some(true) if js_truthy(block.get("is_error")) && !text.contains(COMPUTER_ROW_MARK) => {
                Some(text)
            }
            Some(true) => Some(wrapped_computer_row(&text)),
            // Read from the middle of a transcript, so the mark has to do.
            None => computer_row(&text),
        }
    }
}

fn texts(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => {
            let texts = blocks.iter().filter_map(|block| block["text"].as_str());
            texts.collect::<Vec<_>>().join("\n")
        }
        _ => String::new(),
    }
}

#[cfg(test)]
#[path = "computer_results_tests.rs"]
mod tests;
