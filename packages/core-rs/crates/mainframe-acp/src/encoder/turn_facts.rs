//! What the turn facts read of one container (#467): its visible top-level
//! parts, its steps, the skill it loads, the task results it carries, and the
//! cost and stream time it reports. The turn pass folds these
//! (`turn_facts_fold.rs`) into the facts each stamp carries, so a client
//! formats facts instead of deriving them. The rules were the desktop turn
//! builder's (its turn end, turn timing, task results, skill matcher and
//! failed-step pass, deleted from the desktop with todo #467), moved here so
//! live, replay and history read them in one place.
//!
//! A container is read once per encoding and the result kept
//! ([`LiveTurns`](super::LiveTurns) keeps one per container), so the fold
//! never touches encoded items.

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::TurnChildKind;
use mainframe_types::acp::tool_call::ToolCallStatus;
use mainframe_types::transcript_presentation::{PresentationState, PresentationTiming};
use serde_json::{Map, Value};

use super::super::{EncodedItem, ItemRole};
use super::facts::is_marker_tool;

/// The tools whose call is the card of a delegated task.
pub(crate) const TASK_TOOLS: [&str; 2] = [
    "mcp__mainframe__delegate_task",
    "mcp__mainframe__computer_run",
];

/// What a container is to the turn facts.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) enum Kind {
    /// A user message; `task_results` are the tasks whose results it is made of.
    Prompt {
        task_results: Vec<String>,
    },
    /// A system message; `skill` names the skill whose text it loads.
    System {
        skill: Option<String>,
    },
    Error,
    #[default]
    Assistant,
}

/// The provider turn a part belongs to, as its presentation says.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Presented {
    pub provider: String,
    pub turn_id: String,
    pub state: PresentationState,
    pub timing: Option<PresentationTiming>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Status {
    Running,
    Success,
    Failed,
    Stopped,
    /// Refused before it ran: by the user or a permission rule (#563). Never a failure.
    Denied,
}

/// A top-level tool call, as the facts read it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Tool {
    pub call_id: String,
    /// Drawn on the spine (a skill, a question, a plan exit), not a step.
    pub marker: bool,
    pub status: Status,
    /// The bare skill name a `Skill` call loads.
    pub skill: Option<String>,
    pub child: Option<TurnChildKind>,
    /// It returned once its work had started, saying nothing of how it went.
    pub launched_only: bool,
    /// What a retry must repeat: the tool and its arguments (`retry_key`).
    pub retry_key: u64,
    /// The task a `delegate_task` call that succeeded shows (its card).
    pub task: Option<String>,
}

/// One visible top-level part: a text, image or reasoning block, or a call.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Unit {
    /// The item the part belongs to, in its container.
    pub item: usize,
    pub presentation: Option<Presented>,
    pub tool: Option<Tool>,
}

/// What the facts read of one container.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Contribution {
    pub kind: Kind,
    pub units: Vec<Unit>,
    pub cost_usd: Option<f64>,
    pub stream_ms: Option<u64>,
    /// Its sub-agents' own items, read for their scopes (`turns_scopes.rs`).
    pub children: Vec<super::scopes::ChildItem>,
    /// Work of an earlier turn's it says ended (`turn_facts_ends.rs`).
    pub ends: ends::Ends,
}

pub(super) fn str_at<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

pub(super) fn text_of(content: &[ContentBlock]) -> String {
    content
        .iter()
        .filter_map(|block| match block {
            ContentBlock::Text { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

/// What a non-assistant container is, or `None` for an assistant one.
fn kind_of(items: &[EncodedItem]) -> Option<Kind> {
    let kind = items.first().and_then(|item| item.namespace()?.get("kind"));
    match kind.and_then(Value::as_str) {
        Some("system") => Some(Kind::System {
            skill: items
                .iter()
                .find_map(|item| item.namespace()?.get("skillLoaded"))
                .and_then(|skill| str_at(skill, "skillName"))
                .map(bare),
        }),
        Some("error") => Some(Kind::Error),
        _ => match items.first() {
            Some(EncodedItem::Message {
                role: ItemRole::User,
                content,
                ..
            }) => Some(Kind::Prompt {
                task_results: task_results(&text_of(content)),
            }),
            _ => None,
        },
    }
}

/// Read one container's encoded `items`.
pub(crate) fn contribution(items: &[EncodedItem]) -> Contribution {
    let ends = ends::read(items);
    let mut out = Contribution {
        ends,
        ..Contribution::default()
    };
    if let Some(kind) = kind_of(items) {
        out.kind = kind;
        return out;
    }
    let none = Map::new();
    for (index, item) in items.iter().enumerate() {
        let ns = item.namespace().unwrap_or(&none);
        if let Some(parent) = item.parent() {
            out.children
                .push(super::scopes::child_item(index, item, ns, parent));
            continue;
        }
        if let Some(meta) = ns.get("messageMeta") {
            out.cost_usd = out
                .cost_usd
                .or_else(|| meta.get("cost_usd").and_then(Value::as_f64));
            out.stream_ms = out
                .stream_ms
                .or_else(|| meta.get("turnDurationMs").and_then(Value::as_u64));
        }
        push_units(&mut out.units, index, item, ns);
    }
    out
}

pub(super) fn push_units(
    out: &mut Vec<Unit>,
    index: usize,
    item: &EncodedItem,
    ns: &Map<String, Value>,
) {
    let parts = presented::parts(item, ns);
    let unit = |block: usize, tool: Option<Tool>| Unit {
        item: index,
        presentation: parts
            .iter()
            .find(|(part, _)| *part == block)
            .map(|(_, presented)| presented.clone()),
        tool,
    };
    let blank = |text: &str| text.trim().is_empty();
    match item {
        EncodedItem::Message { content, .. } => {
            for (block, entry) in content.iter().enumerate() {
                if !matches!(entry, ContentBlock::Text { text, .. } if blank(text)) {
                    out.push(unit(block, None));
                }
            }
        }
        EncodedItem::Thought { content, .. } => {
            let said = content
                .iter()
                .any(|block| matches!(block, ContentBlock::Text { text, .. } if !blank(text)));
            if said {
                out.push(unit(0, None));
            }
        }
        EncodedItem::ToolCall {
            id,
            title,
            status,
            raw_input,
            content,
            ..
        } => {
            let result = calls::ResultText::new(content);
            let call_id = ns
                .get("sourceToolCallId")
                .and_then(Value::as_str)
                .unwrap_or(id);
            out.push(unit(
                0,
                Some(tool(call_id, title, *status, raw_input, &result, ns)),
            ));
        }
    }
}

fn tool(
    call_id: &str,
    title: &str,
    status: ToolCallStatus,
    args: &Value,
    result: &calls::ResultText<'_>,
    ns: &Map<String, Value>,
) -> Tool {
    let name = tool_name(title, ns, result);
    let status = match status {
        ToolCallStatus::Pending | ToolCallStatus::InProgress => Status::Running,
        ToolCallStatus::Completed => Status::Success,
        ToolCallStatus::Failed if ns.get("toolDenied") == Some(&Value::Bool(true)) => {
            Status::Denied
        }
        ToolCallStatus::Failed => Status::Failed,
        _ => Status::Stopped,
    };
    let child = match name {
        "Task" | "CollabAgent" => Some(TurnChildKind::Agent),
        name if TASK_TOOLS.contains(&name) => Some(TurnChildKind::Task),
        "Workflow" | "RunWorkflow" => Some(TurnChildKind::Workflow),
        _ => None,
    };
    let settled = matches!(status, Status::Success | Status::Failed);
    Tool {
        call_id: call_id.to_string(),
        marker: is_marker_tool(name),
        status,
        skill: (name == "Skill").then(|| {
            let skill = args.get("skill").and_then(Value::as_str).unwrap_or("");
            bare(&display_text(skill))
        }),
        child,
        launched_only: launched_only(name, args, result),
        retry_key: if settled {
            retry_key(name, call_id, args)
        } else {
            0
        },
        task: (TASK_TOOLS.contains(&name) && status == Status::Success)
            .then(|| delegate_task_id(result.get()))
            .flatten(),
    }
}

#[path = "turn_facts_calls.rs"]
mod calls;
#[path = "turn_facts_ends.rs"]
pub(crate) mod ends;
#[path = "turn_facts_names.rs"]
mod names;
#[path = "turn_facts_presented.rs"]
mod presented;
pub(super) use names::bare;
use names::display_text;
#[cfg(test)]
#[path = "turn_facts_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "turn_facts_tests_totals.rs"]
mod tests_totals;
pub(crate) use calls::{agent_launched, delegate_task_id};
use calls::{launched_only, retry_key, tool_name};
pub(super) use mainframe_types::task_result::task_results;
