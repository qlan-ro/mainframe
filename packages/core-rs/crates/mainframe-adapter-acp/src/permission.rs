//! An agent's request to run a tool: the card it becomes, and the option that answers it.

use crate::{
    connection::Wire,
    tool::{Call, Shape},
};
use mainframe_types::{
    acp::permission::{PermissionOption, PermissionOptionKind as Kind},
    adapter::{ControlBehavior, ControlRequest, ControlResponse, PermissionScope},
    sync::LockExt,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Component, Path},
};

/// The requests Mainframe answers itself, for an agent without such a mode of its own.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub enum Approves {
    #[default]
    Nothing,
    /// Edits of files inside the project.
    Edits,
    Everything,
}

impl Approves {
    pub fn covers(self, tool: &Value, project: &Path) -> bool {
        match self {
            Self::Nothing => false,
            Self::Everything => true,
            Self::Edits => tool["kind"] == "edit" && edits_inside(tool, project),
        }
    }
}

fn edits_inside(tool: &Value, project: &Path) -> bool {
    let Ok(project) = project.canonicalize() else {
        return false;
    };
    let located = tool["locations"].as_array().into_iter().flatten();
    let mut paths = located
        .map(|l| &l["path"])
        .chain(Some(&tool["rawInput"]["file_path"]))
        .filter(|path| !path.is_null())
        .peekable();
    paths.peek().is_some() && paths.all(|p| p.as_str().is_some_and(|p| inside(p, &project)))
}

/// Follows links, also those of a folder that a new file goes into.
fn inside(path: &str, project: &Path) -> bool {
    let path = project.join(path);
    if path.components().any(|c| c == Component::ParentDir) {
        return false;
    }
    path.ancestors()
        .find(|p| p.symlink_metadata().is_ok())
        .and_then(|p| p.canonicalize().ok())
        .is_some_and(|p| p.starts_with(project))
}

pub fn build(wire: &Wire, p: &Value) -> Option<(ControlRequest, Vec<PermissionOption>)> {
    let tool = &p["toolCall"];
    let mut options: Vec<PermissionOption> = serde_json::from_value(p["options"].clone()).ok()?;
    let mut ids = std::collections::HashSet::new();
    if options.is_empty()
        || options
            .iter()
            .any(|o| o.option_id.is_empty() || !ids.insert(o.option_id.clone()))
    {
        return None;
    }
    for o in &mut options {
        o.meta = Some(json!({"_mainframe.dev":{"updatedInput":{"acpOptionId":o.option_id}}}));
    }
    let tool_use_id = tool["toolCallId"].as_str()?.to_owned();
    let title = tool["title"].as_str().unwrap_or("Tool request");
    let shape = if crate::tool::of_subagent(tool, &p["sessionId"]) {
        Some(Call::of(tool).shape())
    } else {
        wire.stream.lock_recover().gate(tool, wire.sink.as_deref())
    };
    let (tool_name, mut input) = match shape {
        Some(Shape {
            name,
            input,
            generic: false,
            ..
        }) => (name, input),
        _ => {
            let mut input: HashMap<String, Value> =
                serde_json::from_value(tool["rawInput"].clone()).unwrap_or_default();
            input.insert("title".into(), json!(title));
            ("ACP tool".into(), input)
        }
    };
    input.remove("acpOptionId");
    let request = ControlRequest {
        request_id: String::new(),
        tool_name,
        tool_use_id,
        input,
        suggestions: vec![],
        decision_reason: Some(title.into()),
        options: Some(options.clone()),
    };
    Some((request, options))
}

/// The option that lets the call run, when `approves` covers it.
pub fn allow_option(options: &[PermissionOption]) -> Option<&PermissionOption> {
    [Kind::AllowOnce, Kind::AllowAlways]
        .into_iter()
        .find_map(|kind| options.iter().find(|o| o.kind == kind))
}

pub fn selected(option: &PermissionOption) -> Value {
    json!({"outcome":{"outcome":"selected","optionId":option.option_id}})
}

pub fn answer(options: &[PermissionOption], r: &ControlResponse) -> Value {
    let id = r
        .updated_input
        .as_ref()
        .and_then(|i| i.get("acpOptionId"))
        .and_then(Value::as_str);
    let allowed = r.behavior == ControlBehavior::Allow;
    let matches =
        |o: &&PermissionOption| matches!(o.kind, Kind::AllowOnce | Kind::AllowAlways) == allowed;
    let choice = if let Some(id) = id {
        options.iter().filter(matches).find(|o| o.option_id == id)
    } else {
        let kind = match (allowed, r.scope) {
            (true, Some(PermissionScope::Session)) => Kind::AllowAlways,
            (true, _) => Kind::AllowOnce,
            (false, _) => Kind::RejectOnce,
        };
        let mut candidates = options.iter().filter(|o| o.kind == kind);
        candidates.next().filter(|_| candidates.next().is_none())
    };
    match choice {
        Some(o) => with_reason(selected(o), r),
        None => json!({"outcome":{"outcome":"cancelled"}}),
    }
}

/// Grok goes on after a refusal that says why, and ends its turn after one that doesn't.
fn with_reason(mut result: Value, r: &ControlResponse) -> Value {
    if r.behavior == ControlBehavior::Deny
        && let Some(reason) = r.message.as_deref().filter(|m| !m.trim().is_empty())
    {
        result["_meta"] = json!({"followup_message":reason});
    }
    result
}

#[cfg(test)]
#[path = "permission_tests.rs"]
mod tests;
