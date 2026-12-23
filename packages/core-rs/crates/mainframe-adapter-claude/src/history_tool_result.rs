//! Shared builders for turning a Claude JSONL `message.content` array plus its
//! `toolUseResult` sidecar into transcript `tool_result` blocks, navigating
//! untyped `serde_json::Value`. Also home to the small JSON compatibility helpers
//! reused by the history-converters / history-subagents siblings.

use mainframe_types::chat::{DiffHunk, MessageContent, MessageContentNode};
use mainframe_types::computer::computer_row;
use mainframe_types::content::ToolResultImage;
use mainframe_types::shared_slice::SharedSlice;
use mainframe_types::shared_str::SharedStr;
use serde::Deserialize;
use serde_json::Value;

use crate::tool_denial::{is_denied, is_interrupted};

// ── shared JSON compatibility helpers ─────────────────────────────────────────────

/// JS truthiness for a possibly-absent JSON value (`!!v`).
pub(crate) fn js_truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true, // arrays/objects are always truthy
    }
}

/// The file text after an Edit/Write, as the one shared allocation every
/// later copy of the result points at.
pub(crate) fn derive_modified_file(
    tur: Option<&Value>,
    original_file: Option<&str>,
) -> Option<SharedStr> {
    let tur = tur?;
    let tur_type = tur.get("type").and_then(Value::as_str);
    if let Some(Value::String(content)) = tur.get("content")
        && (tur_type == Some("create") || tur_type == Some("update"))
    {
        return Some(content.as_str().into());
    }
    if let (Some(original), Some(Value::String(old_str))) = (original_file, tur.get("oldString")) {
        let new_str = tur
            .get("newString")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let modified = if js_truthy(tur.get("replaceAll")) {
            // `.split(oldStr).join(newStr)` — replace ALL occurrences.
            original.replace(old_str, &new_str)
        } else {
            // `.replace(oldStr, newStr)` — replace the FIRST occurrence only.
            original.replacen(old_str, &new_str, 1)
        };
        return Some(modified.into());
    }
    None
}

fn first_text(content: &Value) -> Option<&str> {
    match content {
        Value::String(text) => Some(text),
        Value::Array(blocks) => blocks.iter().find_map(|block| block.get("text")?.as_str()),
        _ => None,
    }
}

pub(crate) fn extract_tool_result_content(content: Option<&Value>) -> String {
    // `JSON.stringify(content ?? '')`: null/absent → '' → `""`.
    let Some(value) = content else {
        return "\"\"".to_string();
    };
    if let Some(row) = first_text(value).and_then(computer_row) {
        return row;
    }
    match value {
        Value::String(s) => s.clone(),
        Value::Array(arr) => {
            let mut texts: Vec<String> = Vec::new();
            for block in arr {
                if let Some(Value::String(t)) = block.get("text") {
                    texts.push(t.clone());
                }
            }
            if !texts.is_empty() {
                return texts.join("\n");
            }
            // An image-only array (no text blocks) never stringifies to JSON —
            // the images travel separately via `extract_tool_result_images`;
            // base64 must never land in the text content.
            let is_image_only = !arr.is_empty()
                && arr
                    .iter()
                    .all(|block| block.get("type").and_then(Value::as_str) == Some("image"));
            if is_image_only {
                return String::new();
            }
            // `JSON.stringify(content)` on a non-text array.
            serde_json::to_string(value).unwrap_or_default()
        }
        Value::Null => "\"\"".to_string(),
        other => serde_json::to_string(other).unwrap_or_default(),
    }
}

/// Extract `source.type == "base64"` image blocks from a `tool_result`
/// content array, in source order. Non-array content and non-base64 or
/// malformed image blocks yield nothing, and neither does a look at the screen.
pub(crate) fn extract_tool_result_images(content: Option<&Value>) -> Vec<ToolResultImage> {
    if content
        .and_then(first_text)
        .and_then(computer_row)
        .is_some()
    {
        return Vec::new();
    }
    let Some(Value::Array(arr)) = content else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|block| {
            if block.get("type").and_then(Value::as_str) != Some("image") {
                return None;
            }
            let source = block.get("source")?;
            if source.get("type").and_then(Value::as_str) != Some("base64") {
                return None;
            }
            let media_type = source
                .get("media_type")
                .and_then(Value::as_str)?
                .to_string();
            // One shared allocation for every later copy of this image.
            let data = source.get("data").and_then(Value::as_str)?.into();
            Some(ToolResultImage {
                media_type,
                data,
                uri: None,
            })
        })
        .collect()
}

pub(super) fn question_result(
    content: String,
    sidecar: Option<&Value>,
    synthetic: bool,
    saved_answers: impl FnOnce() -> Option<Value>,
) -> String {
    if ![
        "The user answered: ",
        "User has answered your questions: ",
        "Your questions have been answered: ",
    ]
    .iter()
    .any(|prefix| content.starts_with(prefix))
    {
        return content;
    }
    if synthetic {
        return serde_json::json!({"questionReplyOrigin": "synthetic"}).to_string();
    }
    let provider = sidecar.and_then(|value| value.get("answers"));
    let saved_record = saved_answers();
    let mut saved = match saved_record {
        Some(record) if record.get("source").and_then(Value::as_str) == Some("structuredReply") => {
            record.get("answers").cloned()
        }
        Some(_) => return serde_json::json!({"questionReplyOrigin": "unverified"}).to_string(),
        None => None,
    };
    if let Some(saved) = saved.as_mut().and_then(Value::as_object_mut) {
        for (question, selection) in saved {
            if let Some(selection) = selection.as_object_mut() {
                let legacy = provider.and_then(|answers| answers.get(question));
                if let Some(legacy) = legacy {
                    selection.insert("legacy".into(), legacy.clone());
                }
            }
        }
    }
    if let Some(answers) = saved.filter(Value::is_object) {
        return serde_json::json!({ "answers": answers, "originalReply": content }).to_string();
    }
    match provider.filter(|value| value.is_object()) {
        Some(answers) => serde_json::json!({ "answers": answers }).to_string(),
        None => content,
    }
}

/// The tool results of a user `record` (live event or transcript entry),
/// each marked refused when the CLI says it never ran (`tool_denial.rs`).
pub(crate) fn build_tool_result_blocks(
    record: &Value,
    message: &Value,
    tur: Option<&Value>,
) -> Vec<MessageContent> {
    let Some(raw_content) = message["content"].as_array() else {
        return Vec::new();
    };

    // The hunks and full file text are parsed once into shared allocations:
    // every block below, and every later copy of each (display item, encoded
    // item, revision log), clones the handle, not the text.
    let sp: Option<SharedSlice<DiffHunk>> = tur
        .and_then(|t| t.get("structuredPatch"))
        .filter(|value| value.as_array().is_some_and(|hunks| !hunks.is_empty()))
        .and_then(|value| Vec::<DiffHunk>::deserialize(value).ok())
        .map(SharedSlice::from);
    let original_text = tur
        .and_then(|t| t.get("originalFile"))
        .and_then(Value::as_str);
    let modified_file = derive_modified_file(tur, original_text);
    let original_file = original_text.map(SharedStr::from);

    let tool_results = raw_content
        .iter()
        .filter(|block| block["type"] == "tool_result");
    let results = tool_results.clone().count();
    let interrupted_result =
        results == 1 && tur.is_some_and(|result| result["interrupted"].as_bool() == Some(true));
    let synthetic = ["isSynthetic", "is_synthetic", "isMeta", "is_meta"]
        .iter()
        .any(|key| record.get(key).and_then(Value::as_bool) == Some(true));
    let mut blocks: Vec<MessageContent> = Vec::new();
    for block in tool_results {
        let tool_use_id = block
            .get("tool_use_id")
            .and_then(Value::as_str)
            .unwrap_or("");
        let text = extract_tool_result_content(block.get("content"));
        let is_error = js_truthy(block.get("is_error"));
        let denied = is_denied(record, tool_use_id, results, is_error, &text);
        let interrupted = interrupted_result
            || is_interrupted(record, tool_use_id, results, is_error, &block["content"]);
        blocks.push(MessageContent::Node(MessageContentNode::ToolResult {
            tool_use_id: tool_use_id.to_string(),
            content: question_result(text, tur, synthetic, || {
                crate::question_answers::load(tool_use_id)
            }),
            is_error,
            denied,
            interrupted,
            structured_patch: sp.clone(),
            original_file: original_file.clone(),
            modified_file: modified_file.clone(),
            images: extract_tool_result_images(block.get("content")),
            parent_tool_use_id: None,
        }));
    }
    blocks
}

#[cfg(test)]
#[path = "history_tool_result_tests.rs"]
mod tests;

// Tool-result image tests live in a sibling file to keep this one
// under the 300-line cap; `super::*` inside it resolves against this module.
#[cfg(test)]
mod image_tests;
