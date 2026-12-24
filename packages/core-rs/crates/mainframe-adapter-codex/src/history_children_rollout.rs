//! A child thread read from its rollout, with the ids and turns live and
//! `thread/read` give it (#467).
//!
//! The text reader rebuilds a child's steps from the rollout's response
//! items, which carry no item ids live would recognise. Beside them the
//! rollout records each turn's start and end and an `item_completed` event
//! per item, holding the id the app-server streamed it under (and a message's
//! phase). Each turn's rebuilt items take those in order, kind by kind, and
//! the turn keeps its id, status and timing, so a step encodes with the id and child-turn
//! presentation it has live. A patch also takes the changes its event recorded,
//! whose line numbers its call lacks. A rollout from before `item_completed`
//! events keeps the reader's fallback ids, prefixed with the child's thread id
//! so two children's steps at the same position never share one.

use serde_json::Value;
use std::collections::{HashMap, HashSet};

use crate::item_types::{FileChange, ImageGenerationItem};
use crate::presentation_fields::ProviderTiming;
use crate::rollout_apply_patch::recorded_changes;
use crate::rollout_fork::forked_child_start_line;
use crate::rollout_reader::parse_response_items_with;
use crate::types::{ThreadItem, ThreadReadTurn};

pub(super) fn child_turns(raw: &str, child: &str) -> (Vec<ThreadItem>, Vec<ThreadReadTurn>) {
    let lines: Vec<&str> = raw.lines().collect();
    let start = forked_child_start_line(&lines).unwrap_or(0);
    let mut turns = Turns {
        child,
        ..Turns::default()
    };
    for line in &lines[start..] {
        turns.line(line);
    }
    turns.flush("inProgress", None);
    (turns.items, turns.turns)
}

#[derive(Default)]
struct Turns<'a> {
    child: &'a str,
    items: Vec<ThreadItem>,
    turns: Vec<ThreadReadTurn>,
    counter: usize,
    kept: Vec<&'a str>,
    image_ids: HashSet<String>,
    has_users: bool,
    turn: Option<String>,
    started_at: Option<u64>,
    /// The item of each `item_completed` in the open turn, in order.
    completed: Vec<Value>,
    /// The changes of each patch recorded in the open turn, by call id.
    patches: HashMap<String, Vec<FileChange>>,
}

impl<'a> Turns<'a> {
    fn line(&mut self, line: &'a str) {
        let Ok(record) = serde_json::from_str::<Value>(line) else {
            return;
        };
        let payload = &record["payload"];
        match (record["type"].as_str(), payload["type"].as_str()) {
            (Some("event_msg"), Some("image_generation_end")) => self.kept.push(line),
            (Some("event_msg"), Some("item_completed"))
                if payload["item"]["type"] == "ImageGeneration" =>
            {
                self.kept.push(line);
            }
            (Some("response_item"), _) => self.kept.push(line),
            (Some("event_msg"), Some("task_started" | "turn_started")) => {
                self.flush("inProgress", None);
                self.turn = payload["turn_id"].as_str().map(str::to_owned);
                self.started_at = payload["started_at"].as_u64();
            }
            (Some("event_msg"), Some("user_message")) => {
                self.has_users = true;
                self.kept.push(line);
            }
            (Some("event_msg"), Some("patch_apply_end")) => {
                self.record_patch(&payload["call_id"], &payload["changes"]);
            }
            (Some("event_msg"), Some("item_completed")) => {
                let item = &payload["item"];
                self.record_patch(&item["id"], &item["changes"]);
                self.completed.push(item.clone());
            }
            (Some("event_msg"), Some("task_complete" | "turn_complete" | "turn_aborted"))
                if self
                    .turn
                    .as_deref()
                    .is_some_and(|id| payload["turn_id"] == id) =>
            {
                let status = if payload["type"] == "turn_aborted" {
                    "interrupted"
                } else {
                    "completed"
                };
                self.flush(status, Some(payload));
            }
            _ => {}
        }
    }

    fn record_patch(&mut self, call_id: &Value, changes: &Value) {
        let changes = recorded_changes(changes);
        if let Some(call_id) = call_id.as_str().filter(|_| !changes.is_empty()) {
            self.patches.insert(call_id.to_owned(), changes);
        }
    }

    /// Rebuild the open turn's items, give them their live ids, and close it.
    fn flush(&mut self, status: &str, end: Option<&Value>) {
        let mut items = parse_response_items_with(
            &self.kept,
            &mut self.counter,
            self.has_users,
            |kind, payload| image_slot(kind, payload, &mut self.image_ids),
        );
        take_recorded_changes(&mut items, std::mem::take(&mut self.patches));
        let mut completed = std::mem::take(&mut self.completed);
        if !self.has_users {
            // Codex stores injected context as role:user response items.
            items.retain(|item| !matches!(item, ThreadItem::UserMessage(_)));
            let user_items = completed
                .iter()
                .filter(|item| item["type"] == "UserMessage")
                .filter_map(|item| serde_json::from_value(item.clone()).ok())
                .map(ThreadItem::UserMessage);
            items.splice(..0, user_items);
        }
        for item in &mut items {
            let kind = kind(item);
            let at = completed
                .iter()
                .position(|c| kind.is_some_and(|k| c["type"] == k));
            if !at.is_some_and(|at| adopt(item, &completed.remove(at))) {
                scope_fallback(item, self.child);
            }
        }
        if let Some(id) = self.turn.take() {
            let timing = ProviderTiming {
                started_at: self.started_at.take(),
                completed_at: end.and_then(|end| end["completed_at"].as_u64()),
                duration_ms: end.and_then(|end| end["duration_ms"].as_u64()),
            };
            self.turns.push(ThreadReadTurn {
                id,
                status: status.into(),
                items: items.clone(),
                timing,
            });
        }
        self.items.extend(items);
        self.kept.clear();
        self.has_users = false;
    }
}

fn take_recorded_changes(items: &mut [ThreadItem], mut patches: HashMap<String, Vec<FileChange>>) {
    for item in items {
        if let ThreadItem::FileChange(item) = item
            && let Some(changes) = patches.remove(&item.id)
        {
            item.changes = changes;
        }
    }
}

// Keep the call's position while the rollout reader pairs commands across image events.
fn image_slot(kind: &str, payload: &Value, seen: &mut HashSet<String>) -> Option<ThreadItem> {
    let id = match (kind, payload["type"].as_str()?) {
        ("response_item", "image_generation_call") => &payload["id"],
        ("event_msg", "image_generation_end") => &payload["call_id"],
        ("event_msg", "item_completed") if payload["item"]["type"] == "ImageGeneration" => {
            &payload["item"]["id"]
        }
        _ => return None,
    }
    .as_str()?;
    if id.is_empty() || !seen.insert(id.to_owned()) {
        return None;
    }
    Some(ThreadItem::ImageGeneration(ImageGenerationItem {
        id: id.to_owned(),
        status: String::new(),
        saved_path: None,
        result: None,
        revised_prompt: None,
    }))
}

/// The `item_completed` kind an item is recorded under.
fn kind(item: &ThreadItem) -> Option<&'static str> {
    Some(match item {
        ThreadItem::AgentMessage(_) => "AgentMessage",
        ThreadItem::Reasoning(_) => "Reasoning",
        ThreadItem::CommandExecution(_) => "CommandExecution",
        ThreadItem::FileChange(_) => "FileChange",
        ThreadItem::McpToolCall(_) => "McpToolCall",
        ThreadItem::UserMessage(_) => "UserMessage",
        _ => return None,
    })
}

/// Take the live id `completed` recorded, and a message's phase; false when
/// it recorded none.
fn adopt(item: &mut ThreadItem, completed: &Value) -> bool {
    let Some(live) = completed["id"].as_str() else {
        return false;
    };
    if let (ThreadItem::AgentMessage(item), Some(phase)) = (&mut *item, completed["phase"].as_str())
    {
        item.phase = Some(phase.to_owned());
    }
    if let Some(id) = id_mut(item) {
        live.clone_into(id);
    }
    true
}

/// Prefix a reader fallback id (`rollout-N`, counted per child from zero)
/// with the child's thread id; ids the rollout recorded stay as they are.
fn scope_fallback(item: &mut ThreadItem, child: &str) {
    if let Some(id) = id_mut(item).filter(|id| id.starts_with("rollout-")) {
        *id = format!("{child}:{id}");
    }
}

fn id_mut(item: &mut ThreadItem) -> Option<&mut String> {
    Some(match item {
        ThreadItem::AgentMessage(item) => &mut item.id,
        ThreadItem::Reasoning(item) => &mut item.id,
        ThreadItem::CommandExecution(item) => &mut item.id,
        ThreadItem::FileChange(item) => &mut item.id,
        ThreadItem::McpToolCall(item) => &mut item.id,
        ThreadItem::UserMessage(item) => &mut item.id,
        _ => return None,
    })
}
