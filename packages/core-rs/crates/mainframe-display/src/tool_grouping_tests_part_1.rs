use super::*;
use mainframe_types::content::LeafContent;
use std::collections::HashSet;

/// The V2 task tools are both
/// hidden (never rendered as raw cards) AND progress (surfaced as
/// `_task_progress`); progress takes precedence over hidden in grouping.
fn claude_cats() -> ToolCategories {
    ToolCategories {
        explore: HashSet::from(["Read".to_string(), "Glob".to_string(), "Grep".to_string()]),
        hidden: HashSet::from([
            "TodoWrite".to_string(),
            "TaskCreate".to_string(),
            "TaskUpdate".to_string(),
            "TaskList".to_string(),
            "TaskGet".to_string(),
            "TaskOutput".to_string(),
            "TaskStop".to_string(),
            "Skill".to_string(),
            "EnterPlanMode".to_string(),
            "AskUserQuestion".to_string(),
        ]),
        progress: HashSet::from(["TaskCreate".to_string(), "TaskUpdate".to_string()]),
        subagent: HashSet::from(["Task".to_string()]),
    }
}

fn empty_cats() -> ToolCategories {
    ToolCategories {
        explore: HashSet::new(),
        hidden: HashSet::new(),
        progress: HashSet::new(),
        subagent: HashSet::new(),
    }
}

fn args1() -> HashMap<String, Value> {
    HashMap::from([("some".to_string(), Value::String("arg".to_string()))])
}

/// A tool-call part fixture: `id` defaults to `call-<tool_name>` and `args`
/// is always `{ "some": "arg" }`.
fn tc(tool_name: &str, id: Option<&str>) -> PartEntry {
    PartEntry::ToolCall {
        tool_call_id: id
            .map(str::to_string)
            .unwrap_or(format!("call-{tool_name}")),
        tool_name: tool_name.to_string(),
        args: args1(),
        category: None,
        parent_tool_use_id: None,
    }
}

/// A tool-call part fixture tagged with a parent tool-use id.
fn tc_tagged(tool_name: &str, id: &str, parent: &str) -> PartEntry {
    PartEntry::ToolCall {
        tool_call_id: id.to_string(),
        tool_name: tool_name.to_string(),
        args: args1(),
        category: None,
        parent_tool_use_id: Some(parent.to_string()),
    }
}

fn tool_call_custom(id: &str, tool_name: &str, args: HashMap<String, Value>) -> PartEntry {
    PartEntry::ToolCall {
        tool_call_id: id.to_string(),
        tool_name: tool_name.to_string(),
        args,
        category: None,
        parent_tool_use_id: None,
    }
}

fn text(t: &str) -> PartEntry {
    PartEntry::Text {
        text: t.to_string(),
        parent_tool_use_id: None,
    }
}

fn str_val(s: &str) -> Value {
    Value::String(s.to_string())
}

fn tool_name_of(p: &PartEntry) -> &str {
    match p {
        PartEntry::ToolCall { tool_name, .. } => tool_name,
        _ => "",
    }
}

fn tool_call_id_of(p: &PartEntry) -> &str {
    match p {
        PartEntry::ToolCall { tool_call_id, .. } => tool_call_id,
        _ => "",
    }
}

/// Compact per-part label for asserting a grouped sequence.
fn label(p: &PartEntry) -> String {
    match p {
        PartEntry::Text { text, .. } => format!("text:{text}"),
        PartEntry::ToolGroup(_) => "tool:_ToolGroup".to_string(),
        PartEntry::TaskProgress(_) => "tool:_TaskProgress".to_string(),
        PartEntry::ToolCall { tool_name, .. } => format!("tool:{tool_name}"),
        _ => "tool:unknown".to_string(),
    }
}

fn group_item_ids(p: &PartEntry) -> Vec<String> {
    match p {
        PartEntry::ToolGroup(e) => e.items.iter().map(|i| i.tool_call_id.clone()).collect(),
        _ => Vec::new(),
    }
}

fn group_item_names(p: &PartEntry) -> Vec<String> {
    match p {
        PartEntry::ToolGroup(e) => e.items.iter().map(|i| i.tool_name.clone()).collect(),
        _ => Vec::new(),
    }
}

fn progress_item_ids(p: &PartEntry) -> Vec<String> {
    match p {
        PartEntry::TaskProgress(e) => e.items.iter().map(|i| i.tool_call_id.clone()).collect(),
        _ => Vec::new(),
    }
}

fn child_ids(p: &PartEntry) -> Vec<String> {
    match p {
        PartEntry::TaskGroup(e) => e
            .children
            .iter()
            .map(|c| tool_call_id_of(c).to_string())
            .collect(),
        _ => Vec::new(),
    }
}

/* ── groupToolCallParts ──────────────────────────────────────────── */
