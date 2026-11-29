//! A reopened sub-agent's last steps, as its card shows them (#467, D2).
//!
//! The live stream appends every record of a running sub-agent to the parent
//! message that launched it (`on_subagent_child`); the wire then sends the
//! card with only its last steps (`mainframe_acp::encoder`, the sub-agent
//! preview). A parent load never parses children, so without this a reopened
//! card would show none. This reads the end of each child transcript, just far
//! enough to cover the steps the preview shows plus a margin for the step
//! groups that can straddle its start, converts the records with the live
//! stream's own conversion (`subagent_assistant_blocks`,
//! `subagent_user_blocks`) and appends them to the launching message, so the
//! card encodes the same live and reopened.
//!
//! Full steps are the child transcript's own business (`history_child.rs`).

use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use serde_json::Value;

use crate::assistant_event::subagent_assistant_blocks;
use crate::user_event::subagent_user_blocks;

/// Step blocks read from a child's end before stopping: the preview's steps
/// (`mainframe_acp::encoder::SUBAGENT_PREVIEW_STEPS`) with room for the
/// grouped explore calls that can sit at the window's start.
const STEP_BLOCKS: usize = 12;
const FIRST_WINDOW: u64 = 64 * 1024;
const MAX_WINDOW: u64 = 4 * 1024 * 1024;

/// Append each launched child's last steps to the message holding its call.
pub(crate) fn inject(
    messages: &mut [ChatMessage],
    agents: &HashMap<String, String>,
    files: &HashSet<String>,
) {
    let by_call: HashMap<&str, &str> = files
        .iter()
        .filter_map(|file| {
            let agent = Path::new(file)
                .file_stem()?
                .to_str()?
                .strip_prefix("agent-")?;
            Some((agents.get(agent)?.as_str(), file.as_str()))
        })
        .collect();
    if by_call.is_empty() {
        return;
    }
    for message in messages {
        let calls: Vec<String> = message
            .content
            .iter()
            .filter_map(|block| match block {
                MessageContent::Node(MessageContentNode::ToolUse {
                    id,
                    name,
                    parent_tool_use_id: None,
                    ..
                }) if matches!(name.as_str(), "Agent" | "Task") => Some(id.clone()),
                _ => None,
            })
            .collect();
        for call in calls {
            if let Some(file) = by_call.get(call.as_str()) {
                message.content.extend(last_steps(file, &call));
            }
        }
    }
}

fn is_step(block: &MessageContent) -> bool {
    !matches!(
        block,
        MessageContent::Node(MessageContentNode::ToolResult { .. })
    )
}

/// The child's newest records as tagged blocks, oldest first: from the
/// start of the file when it is short, else from a line boundary far enough
/// back to hold [`STEP_BLOCKS`] steps.
fn last_steps(path: &str, call: &str) -> Vec<MessageContent> {
    let Ok(mut file) = std::fs::File::open(path) else {
        return Vec::new();
    };
    let Ok(length) = file.metadata().map(|meta| meta.len()) else {
        return Vec::new();
    };
    let mut window = FIRST_WINDOW;
    loop {
        let start = length.saturating_sub(window);
        let mut bytes = Vec::new();
        if file.seek(SeekFrom::Start(start)).is_err()
            || (&mut file)
                .take(length - start)
                .read_to_end(&mut bytes)
                .is_err()
        {
            return Vec::new();
        }
        let blocks = convert(&bytes, start != 0, call);
        let steps = blocks.iter().filter(|block| is_step(block)).count();
        if start == 0 || steps >= STEP_BLOCKS || window >= MAX_WINDOW {
            return blocks;
        }
        window *= 2;
    }
}

fn convert(bytes: &[u8], cut: bool, call: &str) -> Vec<MessageContent> {
    let mut records = bytes.split(|byte| *byte == b'\n');
    if cut {
        records.next();
    }
    let mut skills = HashMap::new();
    let mut blocks = Vec::new();
    for line in records {
        let Ok(record) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        match record.get("type").and_then(Value::as_str) {
            Some("assistant") => {
                if let Some(content) = record.pointer("/message/content").and_then(Value::as_array)
                {
                    blocks.extend(subagent_assistant_blocks(content, call));
                }
            }
            Some("user") => blocks.extend(subagent_user_blocks(&record, "", &mut skills, call).0),
            _ => {}
        }
    }
    blocks
}

#[cfg(test)]
#[path = "history_agent_preview_tests.rs"]
mod tests;
