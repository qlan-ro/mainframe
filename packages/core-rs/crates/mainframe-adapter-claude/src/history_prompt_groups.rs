//! Prompt-group provenance for reloaded Claude history.
//!
//! A reply to a hidden prompt (a `<task-notification>`, an `isMeta` resume)
//! has no visible user message before it, so display grouping would merge it
//! into the previous reply. The native prompt ID or notification UUID names the group.
//! An assistant record belongs to the prompt of its nearest user ancestor
//! along `parentUuid`. The index is built from every main-transcript record
//! before visibility filtering, so hidden prompts still name their group.
//!
//! Ancestry that is missing, cyclic, or reaches a root without a prompt is
//! unknown: the message gets no key and display grouping keeps today's merge.
//! Duplicate UUIDs keep their first record.

use std::collections::{HashMap, HashSet};

use mainframe_types::chat::ChatMessage;
use mainframe_types::transcript_presentation::{HIDDEN_PROMPT_EVENT_KEY, TURN_GROUP_KEY};
use serde_json::Value;

struct Record {
    parent: Option<String>,
    /// Session-scoped prompt group, on user records with a prompt identity.
    prompt: Option<Prompt>,
}

#[derive(Clone)]
struct Prompt {
    group: String,
    event: Option<String>,
}

pub(crate) fn prompt_group_key(session: &str, prompt_id: &str) -> String {
    serde_json::json!([session, prompt_id]).to_string()
}

pub(crate) fn prompt_id(entry: &Value, notification: bool) -> Option<&str> {
    text_field(entry, "promptId")
        .or_else(|| notification.then(|| text_field(entry, "uuid")).flatten())
}

pub(crate) fn notification_body(entry: &Value) -> Option<&str> {
    let body = entry.pointer("/message/content")?;
    let text = body.as_str().or_else(|| {
        let blocks = body.as_array()?;
        (blocks.len() == 1 && text_field(&blocks[0], "type") == Some("text"))
            .then(|| text_field(&blocks[0], "text"))
            .flatten()
    })?;
    text.trim()
        .strip_prefix("<task-notification>")?
        .strip_suffix("</task-notification>")
}

pub(crate) fn notification_field<'a>(payload: &'a str, open: &str, close: &str) -> Option<&'a str> {
    let (_, contents) = payload.split_once(open)?;
    let (value, _) = contents.split_once(close)?;
    Some(value.trim()).filter(|s| !s.is_empty())
}

pub(crate) fn notification_summary(entry: &Value) -> Option<String> {
    let payload = notification_body(entry)?;
    let field = |open, close| notification_field(payload, open, close);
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

#[derive(Default)]
pub(crate) struct PromptGroups {
    records: HashMap<String, Record>,
    /// Loaded-message index of each assistant message and its native uuid.
    tracked: Vec<(usize, String)>,
}

fn text_field<'a>(entry: &'a Value, key: &str) -> Option<&'a str> {
    entry
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

impl PromptGroups {
    /// Index one main-transcript record, visible or not.
    pub(crate) fn observe(&mut self, entry: &Value, session_id: &str) {
        let Some(uuid) = text_field(entry, "uuid") else {
            return;
        };
        if self.records.contains_key(uuid) {
            return;
        }
        let prompt = if text_field(entry, "type") == Some("user") {
            let event = notification_summary(entry);
            prompt_id(entry, event.is_some()).map(|id| {
                let session = text_field(entry, "sessionId").unwrap_or(session_id);
                Prompt {
                    group: prompt_group_key(session, id),
                    event,
                }
            })
        } else {
            None
        };
        let parent = text_field(entry, "parentUuid").map(str::to_string);
        self.records
            .insert(uuid.to_string(), Record { parent, prompt });
    }

    /// Remember that loaded message `index` came from `entry`.
    pub(crate) fn track(&mut self, index: usize, entry: &Value) {
        if let Some(uuid) = text_field(entry, "uuid") {
            self.tracked.push((index, uuid.to_string()));
        }
    }

    /// Stamp each tracked message whose prompt group resolves.
    pub(crate) fn apply(self, messages: &mut [ChatMessage]) {
        let mut memo: HashMap<String, Option<Prompt>> = HashMap::new();
        for (index, uuid) in &self.tracked {
            let (Some(group), Some(message)) =
                (self.resolve(uuid, &mut memo), messages.get_mut(*index))
            else {
                continue;
            };
            let meta = message.metadata.get_or_insert_default();
            meta.insert(TURN_GROUP_KEY.into(), Value::String(group.group));
            if let Some(event) = group.event {
                meta.insert(HIDDEN_PROMPT_EVENT_KEY.into(), Value::String(event));
            }
        }
    }

    /// Whether a message tracked at index `from` or later has an ancestor
    /// chain that names a record this read never saw. Read from the end of a
    /// file, such a chain may reach its prompt before where the read began, so
    /// the group the full read finds cannot be told.
    pub(crate) fn chains_leave_records(&self, from: usize) -> bool {
        self.tracked
            .iter()
            .filter(|(index, _)| *index >= from)
            .any(|(_, uuid)| {
                let mut visited: HashSet<&str> = HashSet::new();
                let mut cursor = Some(uuid.as_str());
                while let Some(current) = cursor {
                    let Some(record) = self.records.get(current) else {
                        return true;
                    };
                    if record.prompt.is_some() || !visited.insert(current) {
                        return false;
                    }
                    cursor = record.parent.as_deref();
                }
                false
            })
    }

    fn resolve(&self, uuid: &str, memo: &mut HashMap<String, Option<Prompt>>) -> Option<Prompt> {
        let mut path: Vec<&str> = Vec::new();
        let mut visited: HashSet<&str> = HashSet::new();
        let mut cursor = Some(uuid);
        let group = loop {
            let Some(current) = cursor else { break None };
            if let Some(known) = memo.get(current) {
                break known.clone();
            }
            let Some(record) = self.records.get(current) else {
                break None;
            };
            if !visited.insert(current) {
                break None;
            }
            path.push(current);
            if let Some(prompt) = &record.prompt {
                break Some(prompt.clone());
            }
            cursor = record.parent.as_deref();
        };
        for node in path {
            memo.insert(node.to_string(), group.clone());
        }
        group
    }
}

#[cfg(test)]
#[path = "history_prompt_groups_tests.rs"]
mod tests;
