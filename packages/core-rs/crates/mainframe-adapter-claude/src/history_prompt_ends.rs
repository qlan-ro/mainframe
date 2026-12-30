//! What a `<task-notification>` says ended, and the launch it names.
//!
//! A notification names the work by its task id, its launching call
//! (`<tool-use-id>`), or both: a background command's often carries only the
//! task id. The end lands on the launching call (`TurnItemMeta::completes`),
//! so a task id resolves through the launch mapping, the CLI's `task_started`
//! live (`transcript_presentation.rs`) and the launch's tool result in history
//! ([`Launches`]). The end also says what the work was and what its row calls
//! it, so a turn the end woke names it before its launch loads.

use std::collections::HashMap;

use mainframe_types::acp::extensions::{CompletionKind, CompletionStatus, TurnCompletion};
use serde_json::Value;

use super::text_field;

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
    Some(summary_or_status(
        field("<summary>", "</summary>"),
        field("<status>", "</status>"),
    ))
}

pub(crate) fn summary_or_status(summary: Option<&str>, status: Option<&str>) -> String {
    summary
        .unwrap_or(match status {
            Some("failed") => "Background task failed",
            Some("stopped" | "cancelled") => "Background task stopped",
            Some("completed") => "Background task finished",
            _ => "Background task update",
        })
        .to_string()
}

/// A notification's end, before its launch is known.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct NotifiedEnd {
    pub call: Option<String>,
    pub task: Option<String>,
    pub status: CompletionStatus,
}

/// What a notification says ended. A notification that names no work or no
/// end (a progress update) says nothing ended.
pub(crate) fn notified_end(entry: &Value) -> Option<NotifiedEnd> {
    let payload = notification_body(entry)?;
    let field = |open, close| notification_field(payload, open, close);
    end_of(
        field("<tool-use-id>", "</tool-use-id>"),
        field("<task-id>", "</task-id>"),
        field("<status>", "</status>"),
    )
}

/// [`notified_end`] of a notification a running turn took in, which the CLI
/// stores as an attachment.
pub(crate) fn taken_in_end(entry: &Value) -> Option<NotifiedEnd> {
    let attachment = entry.get("attachment")?;
    (text_field(attachment, "commandMode") == Some("task-notification"))
        .then(|| serde_json::json!({"message": {"content": attachment["prompt"]}}))
        .and_then(|notification| notified_end(&notification))
}

/// [`notified_end`] of the CLI's `system/task_notification`.
pub(crate) fn system_end(event: &Value) -> Option<NotifiedEnd> {
    end_of(
        text_field(event, "tool_use_id"),
        text_field(event, "task_id"),
        text_field(event, "status"),
    )
}

fn end_of(call: Option<&str>, task: Option<&str>, status: Option<&str>) -> Option<NotifiedEnd> {
    let status = status
        .filter(|word| {
            matches!(
                *word,
                "completed" | "failed" | "stopped" | "cancelled" | "killed"
            )
        })
        .and_then(CompletionStatus::parse)?;
    (call.is_some() || task.is_some()).then(|| NotifiedEnd {
        call: call.map(str::to_string),
        task: task.map(str::to_string),
        status,
    })
}

/// What a background launch's work is and what its row calls it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Work {
    pub kind: CompletionKind,
    pub label: Option<String>,
}

fn input_text<'a>(input: &'a Value, key: &str) -> Option<&'a str> {
    input
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
}

/// A `tool_use` block that starts work in the background: its call and work.
/// The label is the one its row shows: a command's description or command, an
/// agent's description or type.
pub(crate) fn launched_work(block: &Value) -> Option<(String, Work)> {
    if block.get("type").and_then(Value::as_str) != Some("tool_use") {
        return None;
    }
    let input = block.get("input")?;
    if input.get("run_in_background").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    let (kind, label) = match block.get("name").and_then(Value::as_str)? {
        "Bash" => (
            CompletionKind::Command,
            input_text(input, "description").or_else(|| input_text(input, "command")),
        ),
        "Task" | "Agent" => (
            CompletionKind::Agent,
            input_text(input, "description").or_else(|| input_text(input, "subagent_type")),
        ),
        _ => return None,
    };
    let call = block.get("id").and_then(Value::as_str)?.to_string();
    let label = label.map(str::to_string);
    Some((call, Work { kind, label }))
}

impl NotifiedEnd {
    /// The end on its launching call, once the call is known: named by the
    /// notification, or by its task through `call_of_task`.
    pub(crate) fn resolve(
        &self,
        call_of_task: impl FnOnce(&str) -> Option<String>,
        work: &HashMap<String, Work>,
    ) -> Option<TurnCompletion> {
        let call = self
            .call
            .clone()
            .or_else(|| self.task.as_deref().and_then(call_of_task))?;
        let work = work.get(&call);
        Some(TurnCompletion {
            kind: work.map(|work| work.kind),
            label: work.and_then(|work| work.label.clone()),
            ..TurnCompletion::new(call, self.status)
        })
    }
}

/// History's launch mapping: each background launch's work, by call, and the
/// call each task id names, from the launch's tool result (a command's
/// background id, an agent's id).
#[derive(Default)]
pub(crate) struct Launches {
    tasks: HashMap<String, String>,
    work: HashMap<String, Work>,
}

impl Launches {
    pub(crate) fn observe(&mut self, entry: &Value) {
        if entry["isSidechain"] == true {
            return;
        }
        let Some(blocks) = entry.pointer("/message/content").and_then(Value::as_array) else {
            return;
        };
        match entry.get("type").and_then(Value::as_str) {
            Some("assistant") => self.work.extend(blocks.iter().filter_map(launched_work)),
            Some("user") => {
                crate::history_subagents::capture_agent_id_mapping(entry, &mut self.tasks);
                for block in blocks {
                    if let Some((call, task)) =
                        mainframe_background_tasks::reconcile::background_launch(entry, block)
                    {
                        self.tasks.insert(task.to_string(), call.to_string());
                    }
                }
            }
            _ => {}
        }
    }

    pub(crate) fn resolve(&self, end: &NotifiedEnd) -> Option<TurnCompletion> {
        end.resolve(|task| self.tasks.get(task).cloned(), &self.work)
    }

    /// Whether the launch `end` names was seen: its call, and that call's work.
    pub(crate) fn knows(&self, end: &NotifiedEnd) -> bool {
        end.call
            .as_ref()
            .or_else(|| end.task.as_ref().and_then(|task| self.tasks.get(task)))
            .is_some_and(|call| self.work.contains_key(call))
    }
}

/// `ends`, once per call: the first a call is named with wins.
pub(crate) fn once_each(ends: impl IntoIterator<Item = TurnCompletion>) -> Vec<TurnCompletion> {
    let mut out: Vec<TurnCompletion> = Vec::new();
    for end in ends {
        if !out.iter().any(|seen| seen.call == end.call) {
            out.push(end);
        }
    }
    out
}
