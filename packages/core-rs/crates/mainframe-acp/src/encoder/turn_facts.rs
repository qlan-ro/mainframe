//! What the turn facts read of one container (#467): its visible top-level
//! parts, its steps, the skill it loads, the task results it carries, and the
//! cost and stream time it reports. The turn pass folds these
//! (`turn_facts_fold.rs`) into the facts each stamp carries, so a client
//! formats facts instead of deriving them. The rules are the desktop turn
//! builder's (`turn-end.ts`, `turn-timing.ts`, `task-results.ts`, the skill
//! matcher and the failed-step pass), moved here so live, replay and history
//! read them in one place.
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
use super::facts::{is_marker_tool, ns};

pub(crate) const DELEGATE_TOOL: &str = "mcp__mainframe__delegate_task";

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
}

fn str_at<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

/// The leading part of a message's name the CLI may add: `/plugin:skill` → `skill`.
pub(crate) fn bare(name: &str) -> String {
    let name = name.strip_prefix('/').unwrap_or(name);
    name.rsplit(':').next().unwrap_or(name).to_string()
}

/// The presentation of block `block` of an item, read from its sources.
fn presented(ns: &Map<String, Value>, block: usize) -> Option<Presented> {
    let sources = ns.get("presentationSources")?.get("sources")?.as_array()?;
    let source = sources.iter().find(|source| {
        source["target"]
            .get("contentBlockIndex")
            .and_then(Value::as_u64)
            .is_none_or(|index| index as usize == block)
    })?;
    let presentation = source.get("presentation")?;
    let state = match str_at(presentation, "state")? {
        "running" => PresentationState::Running,
        "completed" => PresentationState::Completed,
        "cancelled" => PresentationState::Cancelled,
        "failed" => PresentationState::Failed,
        "invalid" => PresentationState::Invalid,
        _ => PresentationState::Unknown,
    };
    let timing = presentation.get("timing").map(|timing| {
        let at = |key: &str| timing.get(key).and_then(Value::as_u64);
        PresentationTiming {
            started_at_ms: at("startedAtMs"),
            completed_at_ms: at("completedAtMs"),
            duration_ms: at("durationMs"),
        }
    });
    Some(Presented {
        provider: str_at(presentation, "provider")?.to_string(),
        turn_id: str_at(presentation, "turnId")?.to_string(),
        state,
        timing,
    })
}

pub(crate) fn text_of(content: &[ContentBlock]) -> String {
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
    let kind = items.first().and_then(ns).and_then(|ns| ns.get("kind"));
    match kind.and_then(Value::as_str) {
        Some("system") => Some(Kind::System {
            skill: items
                .iter()
                .filter_map(ns)
                .find_map(|ns| ns.get("skillLoaded"))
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
    let mut out = Contribution::default();
    if let Some(kind) = kind_of(items) {
        out.kind = kind;
        return out;
    }
    let none = Map::new();
    for (index, item) in items.iter().enumerate() {
        let ns = ns(item).unwrap_or(&none);
        if ns.contains_key("parentToolCallId") {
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

fn push_units(out: &mut Vec<Unit>, index: usize, item: &EncodedItem, ns: &Map<String, Value>) {
    let unit = |block: usize, tool: Option<Tool>| Unit {
        item: index,
        presentation: presented(ns, block),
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

/// The name the desktop draws a call under: every sub-agent is a `Task`.
fn tool_name<'a>(
    title: &'a str,
    ns: &Map<String, Value>,
    result: &calls::ResultText<'_>,
) -> &'a str {
    let subagent = ns.get("subagent").and_then(Value::as_bool) == Some(true);
    if (subagent || (title == "SendMessage" && resumed_agent(result.get())))
        && title != "CollabAgent"
    {
        "Task"
    } else {
        title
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
        ToolCallStatus::Failed => Status::Failed,
        _ => Status::Stopped,
    };
    let child = match name {
        "Task" | "CollabAgent" => Some(TurnChildKind::Agent),
        DELEGATE_TOOL => Some(TurnChildKind::Task),
        "Workflow" | "RunWorkflow" => Some(TurnChildKind::Workflow),
        _ => None,
    };
    let settled = matches!(status, Status::Success | Status::Failed);
    Tool {
        call_id: call_id.to_string(),
        marker: is_marker_tool(name),
        status,
        skill: (name == "Skill")
            .then(|| args.get("skill").and_then(Value::as_str).map(bare))
            .flatten(),
        child,
        launched_only: launched_only(name, args, result),
        retry_key: if settled {
            retry_key(name, call_id, args)
        } else {
            0
        },
    }
}

#[path = "turn_facts_calls.rs"]
mod calls;
#[cfg(test)]
#[path = "turn_facts_tests.rs"]
mod tests;
pub(crate) use calls::{delegate_task_id, task_results};
use calls::{launched_only, resumed_agent, retry_key};
