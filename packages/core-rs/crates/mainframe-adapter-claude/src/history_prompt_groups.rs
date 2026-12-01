//! Prompt-group provenance for reloaded Claude history.
//!
//! A reply to a hidden prompt (a `<task-notification>`, an `isMeta` resume)
//! has no visible user message before it, so display grouping would merge it
//! into the previous reply. Hidden prompts include the record UUID in their group key when available.
//! An assistant record belongs to the prompt of its nearest user ancestor
//! along `parentUuid`. The index is built from every main-transcript record
//! before visibility filtering, so hidden prompts still name their group.
//!
//! Ancestry that is missing, cyclic, or reaches a root without a prompt is
//! unknown: the message gets no key and display grouping keeps today's merge.
//! Duplicate UUIDs keep their first record.

use std::collections::{HashMap, HashSet};

use mainframe_types::chat::ChatMessage;
use mainframe_types::transcript_presentation::{
    ENDED_TASKS_KEY, HIDDEN_PROMPT_EVENT_KEY, TURN_GROUP_KEY,
};
use serde_json::Value;

#[path = "history_prompt_ends.rs"]
pub(crate) mod ends;
use ends::{Launches, NotifiedEnd};
pub(crate) use ends::{notification_body, notification_field, notification_summary};

#[derive(Default)]
struct Record {
    parent: Option<String>,
    /// Session-scoped prompt group, on user records with a prompt identity.
    prompt: Option<Prompt>,
    /// A notification that came while a turn ran: no boundary of the turn it
    /// came in, which goes on through it, but the wake of the turn after.
    queued: Option<Prompt>,
    /// An assistant record that ended its turn.
    ends_turn: bool,
}

#[derive(Clone)]
struct Prompt {
    group: String,
    event: Option<String>,
    end: Option<NotifiedEnd>,
}

/// A record's prompt group, and the ends of notifications that came while its
/// turn ran.
type Resolved = (Option<Prompt>, Vec<NotifiedEnd>);

pub(crate) struct PromptIdentity {
    id: String,
    record: Option<String>,
}

impl PromptIdentity {
    pub(crate) fn from_entry(entry: &Value, notification: bool) -> Option<Self> {
        let uuid = text_field(entry, "uuid");
        let id = text_field(entry, "promptId").or_else(|| uuid.filter(|_| notification))?;
        let record = if notification || is_meta(entry) {
            uuid.map(str::to_string)
        } else {
            None
        };
        Some(Self {
            id: id.to_string(),
            record,
        })
    }

    pub(crate) fn group_key(&self, session: &str) -> String {
        match &self.record {
            Some(record) => serde_json::json!([session, self.id, record]),
            None => serde_json::json!([session, self.id]),
        }
        .to_string()
    }
}

fn is_meta(entry: &Value) -> bool {
    ["isMeta", "is_meta"].iter().any(|key| entry[*key] == true)
}

pub(crate) fn continues_prompt(entry: &Value) -> bool {
    let Some(blocks) = entry.pointer("/message/content").and_then(Value::as_array) else {
        return false;
    };
    (!blocks.is_empty()
        && blocks
            .iter()
            .all(|block| text_field(block, "type") == Some("tool_result")))
        || (is_meta(entry)
            && blocks
                .first()
                .and_then(|block| text_field(block, "text"))
                .and_then(crate::history_converters::match_base_dir)
                .is_some())
}

#[derive(Default)]
pub(crate) struct PromptGroups {
    records: HashMap<String, Record>,
    unlinked_prompt: Option<Record>,
    /// Loaded-message index of each assistant message and its native uuid.
    tracked: Vec<(usize, String)>,
    launches: Launches,
}

fn text_field<'a>(entry: &'a Value, key: &str) -> Option<&'a str> {
    entry
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

impl PromptGroups {
    /// Index one main-transcript record, visible or not. `turn_running`: a
    /// turn was in progress when it was written.
    pub(crate) fn observe(&mut self, entry: &Value, session_id: &str, turn_running: bool) {
        let uuid = text_field(entry, "uuid");
        if uuid.is_some_and(|uuid| self.records.contains_key(uuid)) {
            return;
        }
        self.launches.observe(entry);
        let kind = text_field(entry, "type");
        let parent = text_field(entry, "parentUuid");
        let mut record = Record {
            parent: parent.map(str::to_string),
            ..Record::default()
        };
        if kind == Some("user") && !continues_prompt(entry) {
            if entry["isSidechain"] != true {
                self.unlinked_prompt = None;
            }
            let event = notification_summary(entry);
            let session = text_field(entry, "sessionId").unwrap_or(session_id);
            let notified = event.is_some();
            let prompt = PromptIdentity::from_entry(entry, notified).map(|identity| Prompt {
                group: identity.group_key(session),
                event,
                end: ends::notified_end(entry),
            });
            if notified && turn_running {
                record.queued = prompt;
            } else {
                record.prompt = prompt;
            }
        }
        if kind == Some("result") {
            self.unlinked_prompt = None;
        }
        if kind == Some("assistant") && entry["isSidechain"] != true {
            // Replies can link directly to the parent of a UUID-less prompt.
            record.prompt = self
                .unlinked_prompt
                .as_ref()
                .filter(|unlinked| unlinked.parent.as_deref() == parent)
                .and_then(|unlinked| unlinked.prompt.clone());
            record.ends_turn = matches!(
                entry
                    .pointer("/message/stop_reason")
                    .and_then(Value::as_str),
                Some("end_turn" | "stop_sequence" | "max_tokens")
            );
        }
        if let Some(uuid) = uuid {
            self.records.insert(uuid.to_string(), record);
        } else if kind == Some("user") && record.prompt.is_some() && entry["isSidechain"] != true {
            self.unlinked_prompt = Some(record);
        }
    }

    /// Remember that loaded message `index` came from `entry`.
    pub(crate) fn track(&mut self, index: usize, entry: &Value) {
        if let Some(uuid) = text_field(entry, "uuid") {
            self.tracked.push((index, uuid.to_string()));
        }
    }

    /// Stamp each tracked message whose prompt group resolves: its group, the
    /// event that woke its turn, and the work notifications said ended, the
    /// wake's own and those that came while its turn ran.
    pub(crate) fn apply(self, messages: &mut [ChatMessage]) {
        let mut memo: HashMap<(String, bool), Resolved> = HashMap::new();
        for (index, uuid) in &self.tracked {
            let (group, ended) = self.resolve(uuid, &mut memo);
            let (Some(group), Some(message)) = (group, messages.get_mut(*index)) else {
                continue;
            };
            let meta = message.metadata.get_or_insert_default();
            meta.insert(TURN_GROUP_KEY.into(), Value::String(group.group));
            if let Some(event) = group.event {
                meta.insert(HIDDEN_PROMPT_EVENT_KEY.into(), Value::String(event));
            }
            let ended = ends::once_each(
                group
                    .end
                    .iter()
                    .chain(&ended)
                    .filter_map(|end| self.launches.resolve(end)),
            );
            if !ended.is_empty()
                && let Ok(ended) = serde_json::to_value(ended)
            {
                meta.insert(ENDED_TASKS_KEY.into(), ended);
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

    /// `uuid`'s prompt group: its nearest prompt along `parentUuid`, or the
    /// wake a notification queued while an earlier turn ran (a turn ended
    /// between them). Notifications that came while its own turn ran add their
    /// ends.
    fn resolve(&self, uuid: &str, memo: &mut HashMap<(String, bool), Resolved>) -> Resolved {
        let Some(record) = self.records.get(uuid) else {
            return (None, Vec::new());
        };
        if let Some(prompt) = &record.prompt {
            return (Some(prompt.clone()), Vec::new());
        }
        let mut visited = HashSet::from([uuid]);
        self.above(record.parent.as_deref(), false, &mut visited, memo)
    }

    /// [`Self::resolve`] from `cursor` up; `ended`: a record between the start
    /// and `cursor` ended its turn, so a queued wake there is this record's.
    fn above<'a>(
        &'a self,
        mut cursor: Option<&'a str>,
        mut ended: bool,
        visited: &mut HashSet<&'a str>,
        memo: &mut HashMap<(String, bool), Resolved>,
    ) -> Resolved {
        let mut path: Vec<(&str, bool, Option<NotifiedEnd>)> = Vec::new();
        let mut found = loop {
            let Some(current) = cursor else {
                break (None, Vec::new());
            };
            if let Some(known) = memo.get(&(current.to_string(), ended)) {
                break known.clone();
            }
            let Some(record) = self.records.get(current) else {
                break (None, Vec::new());
            };
            if !visited.insert(current) {
                break (None, Vec::new());
            }
            if let Some(prompt) = &record.prompt {
                break (Some(prompt.clone()), Vec::new());
            }
            match &record.queued {
                Some(wake) if ended => break (Some(wake.clone()), Vec::new()),
                Some(wake) => path.push((current, ended, wake.end.clone())),
                None => path.push((current, ended, None)),
            }
            ended |= record.ends_turn;
            cursor = record.parent.as_deref();
        };
        for (node, ended, end) in path.into_iter().rev() {
            if let Some(end) = end {
                found.1.insert(0, end);
            }
            memo.insert((node.to_string(), ended), found.clone());
        }
        found
    }
}

#[cfg(test)]
#[path = "history_prompt_groups_tests.rs"]
mod tests;
