//! Prompt-group provenance for reloaded Claude history.
//!
//! A reply to a hidden prompt (a `<task-notification>`, an `isMeta` resume)
//! has no visible user message before it, so display grouping would merge it
//! into the previous reply. History groups replies exactly as the live stream
//! does (`transcript_presentation.rs`): a group (a provider turn, one *part*
//! of a Mainframe turn, #526) opens at the first top-level reply after the
//! previous group closed, and closes when a reply ends its turn
//! (`end_turn`, `stop_sequence`, `max_tokens`) or the user interrupts. Its key
//! is `[session, API message id of its first reply]`, the key the live epoch
//! carries, so a turn and its parts split identically watched and reopened
//! (#467). The group's hidden prompt event is the last non-tool user record
//! seen while no group was open, as live's pending prompt event.
//!
//! Records are read in file order, before visibility filtering, so hidden
//! prompts and replies with no visible content still count.

use std::collections::HashMap;

use mainframe_types::chat::ChatMessage;
use mainframe_types::transcript_presentation::{HIDDEN_PROMPT_EVENT_KEY, TURN_GROUP_KEY};
use serde_json::Value;

pub(crate) fn notification_summary(entry: &Value) -> Option<String> {
    let body = entry.pointer("/message/content")?;
    let text = body.as_str().or_else(|| {
        let blocks = body.as_array()?;
        (blocks.len() == 1 && text_field(&blocks[0], "type") == Some("text"))
            .then(|| text_field(&blocks[0], "text"))
            .flatten()
    })?;
    let payload = text
        .trim()
        .strip_prefix("<task-notification>")?
        .strip_suffix("</task-notification>")?;
    let field = |open, close| {
        let (_, contents) = payload.split_once(open)?;
        let (value, _) = contents.split_once(close)?;
        Some(value.trim()).filter(|s| !s.is_empty())
    };
    Some(
        field("<summary>", "</summary>")
            .unwrap_or(match field("<status>", "</status>") {
                Some("failed") => "Background task failed",
                Some("stopped" | "cancelled") => "Background task stopped",
                Some("completed") => "Background task finished",
                _ => "Background task update",
            })
            .to_string(),
    )
}

#[derive(Clone)]
struct Group {
    key: String,
    event: Option<String>,
    /// Loaded-message index of the group's first tracked reply, once known.
    first: Option<usize>,
}

#[derive(Default)]
pub(crate) struct PromptGroups {
    groups: Vec<Group>,
    /// Native uuid of each top-level reply → its group.
    replies: HashMap<String, usize>,
    open: Option<usize>,
    /// The API message of the last reply and its group: the JSONL repeats a
    /// message's final `stop_reason` on every one of its entries, so the
    /// entries after the first that "ends" the turn still belong to it.
    last: Option<(String, usize)>,
    pending_event: Option<String>,
    /// Loaded-message index of each tracked reply and its group.
    tracked: Vec<(usize, usize)>,
}

fn text_field<'a>(entry: &'a Value, key: &str) -> Option<&'a str> {
    entry
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

/// A user record that is not only tool results.
fn is_prompt_record(entry: &Value) -> bool {
    match entry.pointer("/message/content") {
        Some(Value::String(_)) => true,
        Some(Value::Array(blocks)) => blocks
            .iter()
            .any(|block| text_field(block, "type") != Some("tool_result")),
        _ => false,
    }
}

fn is_interrupt(entry: &Value) -> bool {
    let content = entry.pointer("/message/content");
    let text = content.and_then(Value::as_str).or_else(|| {
        content?
            .as_array()?
            .iter()
            .find_map(|block| text_field(block, "text"))
    });
    text.is_some_and(|t| t.trim_start().starts_with("[Request interrupted by user"))
}

fn ends_turn(entry: &Value) -> bool {
    matches!(
        entry
            .pointer("/message/stop_reason")
            .and_then(Value::as_str),
        Some("end_turn" | "stop_sequence" | "max_tokens")
    )
}

impl PromptGroups {
    /// Index one main-transcript record, visible or not, in file order.
    pub(crate) fn observe(&mut self, entry: &Value, session_id: &str) {
        if entry.get("isSidechain").and_then(Value::as_bool) == Some(true) {
            return;
        }
        match text_field(entry, "type") {
            Some("user") if is_interrupt(entry) => self.open = None,
            Some("user") if is_prompt_record(entry) && self.open.is_none() => {
                self.pending_event = notification_summary(entry);
            }
            Some("assistant") => self.observe_reply(entry, session_id),
            _ => {}
        }
    }

    fn observe_reply(&mut self, entry: &Value, session_id: &str) {
        let Some(uuid) = text_field(entry, "uuid") else {
            return;
        };
        if self.replies.contains_key(uuid) {
            return;
        }
        let api_id = entry
            .pointer("/message/id")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty());
        let same_message = match (&self.last, api_id) {
            (Some((last, group)), Some(id)) if last == id => Some(*group),
            _ => None,
        };
        let group = match self.open.or(same_message) {
            Some(group) => group,
            None => {
                let session = text_field(entry, "sessionId").unwrap_or(session_id);
                let first = api_id.unwrap_or(uuid);
                self.groups.push(Group {
                    key: serde_json::json!([session, first]).to_string(),
                    event: self.pending_event.take(),
                    first: None,
                });
                self.groups.len() - 1
            }
        };
        self.open = (!ends_turn(entry)).then_some(group);
        self.last = api_id.map(|id| (id.to_string(), group));
        self.replies.insert(uuid.to_string(), group);
    }

    /// Remember that loaded message `index` came from `entry`.
    pub(crate) fn track(&mut self, index: usize, entry: &Value) {
        let Some(group) = text_field(entry, "uuid").and_then(|uuid| self.replies.get(uuid)) else {
            return;
        };
        let group = *group;
        self.groups[group].first.get_or_insert(index);
        self.tracked.push((index, group));
    }

    /// Stamp each tracked message with its group.
    pub(crate) fn apply(self, messages: &mut [ChatMessage]) {
        for (index, group) in &self.tracked {
            let (Some(group), Some(message)) = (self.groups.get(*group), messages.get_mut(*index))
            else {
                continue;
            };
            let meta = message.metadata.get_or_insert_default();
            meta.insert(TURN_GROUP_KEY.into(), Value::String(group.key.clone()));
            if let Some(event) = &group.event {
                meta.insert(HIDDEN_PROMPT_EVENT_KEY.into(), Value::String(event.clone()));
            }
        }
    }

    /// Whether a message tracked at index `from` or later belongs to a group
    /// that began before it. Read from the end of a file, such a group's
    /// first reply (its key) lies before where the read began, so the key the
    /// full read finds cannot be told.
    pub(crate) fn chains_leave_records(&self, from: usize) -> bool {
        self.tracked
            .iter()
            .filter(|(index, _)| *index >= from)
            .any(|(_, group)| self.groups[*group].first.is_none_or(|first| first < from))
    }
}

#[cfg(test)]
#[path = "history_prompt_groups_tests.rs"]
mod tests;
