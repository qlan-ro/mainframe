//! The full text of one tool result in a Codex rollout, for the
//! `GET /api/chats/{id}/tool-result/{toolUseId}` expand route — the Codex
//! counterpart of the Claude adapter's `read_tool_result_from_jsonl`. A
//! tool call's display id is the rollout `call_id`, so the route can look a
//! truncated result up by the id the card already holds.
//!
//! Only the `response_item` records that carry an output are read
//! (`function_call_output`, `custom_tool_call_output`); a shell execution's
//! output is returned with Codex's `Process exited with code N … Output:`
//! header stripped, the same text the transcript card previews.

use std::io::ErrorKind;
use std::path::Path;

use mainframe_types::computer::{
    is_private_computer_tool, leading_computer_row, wrapped_computer_row,
};
use serde::Deserialize;

use crate::rollout_reconstruct::parse_rollout_output;
use crate::rollout_stream::open_rollout_lines;

#[derive(Deserialize)]
struct Record {
    #[serde(rename = "type", default)]
    kind: Option<String>,
    #[serde(default)]
    payload: Option<Payload>,
}

#[derive(Deserialize)]
struct Payload {
    #[serde(rename = "type", default)]
    kind: Option<String>,
    #[serde(default)]
    call_id: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    namespace: Option<String>,
    #[serde(default)]
    output: Option<Output>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Output {
    Text(String),
    Blocks(Vec<Block>),
}

#[derive(Deserialize)]
struct Block {
    #[serde(default)]
    text: Option<String>,
}

impl Output {
    fn into_text(self) -> String {
        match self {
            Output::Text(text) => text,
            Output::Blocks(blocks) => blocks.into_iter().filter_map(|b| b.text).collect(),
        }
    }
}

/// The output text of the rollout record whose `call_id` is `call_id`, or
/// `None` when the file cannot be read or holds no such output. A plain path
/// whose file is gone is retried as `<path>.zst`: Codex compresses a finished
/// thread's rollout after the path was handed out.
pub async fn read_tool_result_from_rollout(file_path: &str, call_id: &str) -> Option<String> {
    let path = Path::new(file_path);
    let opened = match open_rollout_lines(path).await {
        Err(err) if err.kind() == ErrorKind::NotFound && !file_path.ends_with(".zst") => {
            open_rollout_lines(Path::new(&format!("{file_path}.zst"))).await
        }
        opened => opened,
    };
    let mut lines = match opened {
        Ok(lines) => lines,
        Err(err) => {
            tracing::warn!(error = %err, file_path = %file_path, "error opening rollout");
            return None;
        }
    };
    // Whether the call was one of our computer tools, once it was read.
    let mut private = None;
    loop {
        let line = match lines.next_line().await {
            Ok(Some(line)) => line,
            Ok(None) => return None,
            Err(err) => {
                tracing::warn!(error = %err, file_path = %file_path, "error scanning rollout");
                return None;
            }
        };
        if line.trim().is_empty() {
            continue;
        }
        // A partially written trailing line is expected while the CLI runs.
        let Ok(record) = serde_json::from_str::<Record>(&line) else {
            continue;
        };
        if let Some(text) = output_for(record, call_id, &mut private) {
            return Some(text);
        }
    }
}

fn output_for(record: Record, call_id: &str, private: &mut Option<bool>) -> Option<String> {
    if record.kind.as_deref() != Some("response_item") {
        return None;
    }
    let payload = record.payload?;
    if payload.call_id.as_deref() != Some(call_id) {
        return None;
    }
    match payload.kind.as_deref() {
        Some("function_call_output" | "custom_tool_call_output") => {}
        Some("function_call" | "custom_tool_call") => {
            *private = Some(is_computer_call(&payload));
            return None;
        }
        _ => return None,
    }
    let raw = payload.output?.into_text();
    let text = parse_rollout_output(&raw).1;
    Some(match private {
        Some(true) => wrapped_computer_row(&text),
        Some(false) => text,
        None => leading_computer_row(&text).unwrap_or(text),
    })
}

fn is_computer_call(payload: &Payload) -> bool {
    let namespace = payload.namespace.as_deref().unwrap_or_default();
    let name = payload.name.as_deref().unwrap_or_default();
    is_private_computer_tool(&format!("{namespace}__{name}"))
}

#[cfg(test)]
#[path = "read_tool_result_from_rollout_tests.rs"]
mod tests;
