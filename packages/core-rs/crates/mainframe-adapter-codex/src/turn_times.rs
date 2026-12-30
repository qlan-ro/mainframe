//! When a reloaded message was said. Codex times a turn, not its items, so a
//! prompt takes the turn's start and everything after it the turn's end.

use std::collections::HashMap;

use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::time::to_iso8601;

use crate::types::{ThreadItem, ThreadReadTurn};

/// `messages` are those of `turns`, in order. A message that carries no item's
/// id, such as a sub-agent's step, belongs to the turn of the one before it.
pub(crate) fn stamp(messages: &mut [ChatMessage], turns: &[ThreadReadTurn]) {
    let mut turn_of = HashMap::new();
    for (index, turn) in turns.iter().enumerate() {
        for id in turn.items.iter().filter_map(item_id) {
            turn_of.entry(id).or_insert(index);
        }
    }
    let (mut current, mut replied) = (0, false);
    for message in messages {
        let known = turn_of.get(source_id(&message.id));
        if let Some(&next) = known.filter(|next| **next > current) {
            (current, replied) = (next, false);
        }
        replied |= message.r#type != ChatMessageType::User;
        if let Some(at) = turns.get(current).and_then(|turn| time(turn, replied)) {
            message.timestamp = at;
        } else {
            message.mark_time_unknown();
        }
    }
}

fn time(turn: &ThreadReadTurn, replied: bool) -> Option<String> {
    let timing = &turn.timing;
    let ended = timing.completed_at.filter(|_| replied);
    let seconds = i64::try_from(ended.or(timing.started_at)?).ok()?;
    chrono::DateTime::from_timestamp(seconds, 0).map(to_iso8601)
}

/// Drops what the conversion appends to an item's id: `:result`, `:<change>`.
fn source_id(id: &str) -> &str {
    let id = id.strip_suffix(":result").unwrap_or(id);
    match id.rsplit_once(':') {
        Some((item, change)) if change.parse::<usize>().is_ok() => item,
        _ => id,
    }
}

fn item_id(item: &ThreadItem) -> Option<&str> {
    Some(match item {
        ThreadItem::AgentMessage(item) => &item.id,
        ThreadItem::Plan(item) => &item.id,
        ThreadItem::Reasoning(item) => &item.id,
        ThreadItem::CommandExecution(item) => &item.id,
        ThreadItem::FileChange(item) => &item.id,
        ThreadItem::McpToolCall(item) => &item.id,
        ThreadItem::WebSearch(item) => &item.id,
        ThreadItem::ImageGeneration(item) => &item.id,
        ThreadItem::UserMessage(item) => crate::history::prompt_id(item),
        ThreadItem::CollabAgentToolCall(item) => &item.id,
        ThreadItem::ContextCompaction(item) => &item.id,
        ThreadItem::SubAgentActivity(item) => &item.id,
        ThreadItem::DynamicToolCall(item) => &item.id,
        ThreadItem::MainframeQuestion(item) => &item.id,
        _ => return None,
    })
}
