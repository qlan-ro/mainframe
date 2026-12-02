//! The record of a question Codex asked through `requestUserInput`.
//!
//! Codex keeps no thread item for that request: `thread/read` and
//! `thread/turns/list` return the turn without it, and its answer only travels
//! back as the JSON-RPC reply. Mainframe therefore keeps the record itself:
//! one JSON line per answered question in
//! `<data dir>/codex-question-records/<turnId>.jsonl`, with the questions,
//! the answers in the shape of the Claude answer store but keyed by Codex
//! question id (two questions may share their text), and the item the
//! question followed. History splices it back into its turn
//! as a `mainframeQuestion` item, so a reload rebuilds the same
//! `AskUserQuestion` call and result the live session drew.

use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_types::chat::{ChatMessage, ChatMessageType};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::history::{make_message, tool_result_block, tool_use_block, vendor_metadata};
use crate::item_types::ThreadItem;
use crate::types::ThreadReadTurn;

/// What the Claude CLI replies when a question is skipped; the frozen card
/// reads it as "Skipped" for either provider.
pub(crate) const SKIPPED_REPLY: &str = "User skipped the question";
const DIR: &str = "codex-question-records";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionItem {
    /// The request's tool call id: the `AskUserQuestion` call's id.
    pub id: String,
    pub turn_id: String,
    /// The last item the turn started before the question; `None` puts the
    /// question at the end of its turn.
    #[serde(default)]
    pub after_item_id: Option<String>,
    /// Codex's own `questions` array, as the gate received it.
    pub questions: Value,
    /// Answers keyed by question id; `None` when nothing was answered.
    #[serde(default)]
    pub answers: Option<Value>,
}

impl QuestionItem {
    fn input(&self) -> HashMap<String, Value> {
        HashMap::from([("questions".to_string(), self.questions.clone())])
    }

    fn reply(&self) -> String {
        match &self.answers {
            Some(answers) => json!({ "answers": answers }).to_string(),
            None => SKIPPED_REPLY.to_string(),
        }
    }

    fn result_id(&self) -> String {
        format!("{}:result", self.id)
    }

    /// The call and its result, as history draws them.
    pub(crate) fn messages(&self, chat_id: &str) -> [ChatMessage; 2] {
        [
            make_message(
                &self.id,
                chat_id,
                ChatMessageType::Assistant,
                vec![tool_use_block(&self.id, "AskUserQuestion", self.input())],
            ),
            make_message(
                &self.result_id(),
                chat_id,
                ChatMessageType::ToolResult,
                vec![tool_result_block(&self.id, &self.reply(), false, None)],
            ),
        ]
    }

    /// The live call, drawn when the question arrives.
    pub(crate) fn emit_call(&self, sink: &Arc<dyn SessionSink>) {
        sink.on_message(
            vec![tool_use_block(&self.id, "AskUserQuestion", self.input())],
            vendor_metadata(&self.id),
        );
    }

    /// The live result, drawn once the question is answered or skipped.
    pub(crate) fn emit_result(&self, sink: &Arc<dyn SessionSink>) {
        sink.on_tool_result(
            vec![tool_result_block(&self.id, &self.reply(), false, None)],
            Some(self.result_id()),
        );
    }
}

/// The data directory's record store, or `None` when no config is loaded.
pub(crate) fn default_root() -> Option<PathBuf> {
    mainframe_runtime::config::get_config()
        .ok()
        .map(|config| PathBuf::from(config.data_dir))
}

fn turn_path(root: &Path, turn_id: &str) -> io::Result<PathBuf> {
    let valid = !turn_id.is_empty()
        && turn_id.len() <= 128
        && turn_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if !valid {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "invalid turn id",
        ));
    }
    Ok(root.join(DIR).join(format!("{turn_id}.jsonl")))
}

pub(crate) fn save(root: &Path, item: &QuestionItem) -> io::Result<()> {
    let path = turn_path(root, &item.turn_id)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut line = serde_json::to_string(item).map_err(io::Error::other)?;
    line.push('\n');
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(line.as_bytes())
}

/// Every record kept for `turn_id`; an unreadable line is skipped.
pub(crate) fn load(root: &Path, turn_id: &str) -> Vec<QuestionItem> {
    let Ok(file) = turn_path(root, turn_id).and_then(fs::File::open) else {
        return Vec::new();
    };
    BufReader::new(file)
        .lines()
        .map_while(Result::ok)
        .filter_map(|line| serde_json::from_str(&line).ok())
        .collect()
}

/// `turns` with each kept question placed after the item it followed, in
/// the order asked (a later question after an earlier one with the same
/// anchor), or `None` when no turn has one.
pub(crate) fn splice(turns: &[ThreadReadTurn], root: &Path) -> Option<Vec<ThreadReadTurn>> {
    let mut found = false;
    let spliced = turns
        .iter()
        .map(|turn| {
            let records = load(root, &turn.id);
            if records.is_empty() {
                return turn.clone();
            }
            found = true;
            let mut turn = turn.clone();
            for record in records {
                let at = record
                    .after_item_id
                    .as_deref()
                    .and_then(|anchor| {
                        turn.items
                            .iter()
                            .position(|item| item_id(item).as_deref() == Some(anchor))
                    })
                    .map_or(turn.items.len(), |index| index + 1);
                let at = at
                    + turn.items[at..]
                        .iter()
                        .take_while(|item| matches!(item, ThreadItem::MainframeQuestion(_)))
                        .count();
                turn.items.insert(at, ThreadItem::MainframeQuestion(record));
            }
            turn
        })
        .collect();
    found.then_some(spliced)
}

fn item_id(item: &ThreadItem) -> Option<String> {
    let value = serde_json::to_value(item).ok()?;
    value.get("id")?.as_str().map(str::to_owned)
}
