//! Subagent inlining for history replay: collect a subagent's assistant blocks
//! and tool_results (from `agent_progress` events and subagent JSONL files),
//! then inject them under the parent thread's Agent/Task tool_use.

use std::collections::HashMap;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;
use serde_json::Value;

use crate::history_tool_result::build_tool_result_blocks;

fn object_to_map(v: Option<&Value>) -> HashMap<String, Value> {
    match v.and_then(Value::as_object) {
        Some(obj) => obj
            .iter()
            .map(|(k, val)| (k.clone(), val.clone()))
            .collect(),
        None => HashMap::new(),
    }
}

/// A call's input, without the document of an `html_render` call (todo #437).
fn tool_input(block: &Value) -> HashMap<String, Value> {
    let mut input = object_to_map(block.get("input"));
    let name = block.get("name").and_then(Value::as_str).unwrap_or("");
    mainframe_types::html_preview::strip_html_render_input(name, &mut input);
    input
}

/// Flatten a subagent assistant message's content (tool_use / text / thinking)
/// onto the accumulated child-block list keyed by parentId.
pub(crate) fn append_assistant_blocks(
    parent_id: &str,
    content: &[Value],
    agent_tools: &mut HashMap<String, Vec<MessageContent>>,
) {
    let mut push = |block| {
        agent_tools
            .entry(parent_id.to_owned())
            .or_default()
            .push(block);
    };
    for block in content {
        match block.get("type").and_then(Value::as_str) {
            Some("tool_use") if block["id"] == parent_id => continue,
            Some("tool_use") => push(MessageContent::Node(MessageContentNode::ToolUse {
                timing: None,
                command_execution: None,
                id: block
                    .get("id")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| nanoid::nanoid!()),
                name: block
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                input: tool_input(block),
                parent_tool_use_id: Some(parent_id.to_string()),
            })),
            Some("text") => {
                let text = block.get("text").and_then(Value::as_str).unwrap_or("");
                if !text.trim().is_empty() {
                    push(MessageContent::Leaf(LeafContent::Text {
                        text: text.to_string(),
                        parent_tool_use_id: Some(parent_id.to_string()),
                    }));
                }
            }
            Some("thinking") => {
                let t = block.get("thinking").and_then(Value::as_str).unwrap_or("");
                if !t.trim().is_empty() {
                    push(MessageContent::Leaf(LeafContent::Thinking {
                        thinking: t.to_string(),
                        parent_tool_use_id: Some(parent_id.to_string()),
                    }));
                }
            }
            _ => {}
        }
    }
}

pub(crate) fn collect_agent_progress_tools(
    entry: &Value,
    agent_tools: &mut HashMap<String, Vec<MessageContent>>,
) {
    let parent_id = match entry
        .get("parentToolUseID")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    {
        Some(p) => p.to_string(),
        None => return,
    };
    let inner = entry
        .get("data")
        .and_then(|d| d.get("message"))
        .and_then(|m| m.get("message"));
    let inner = match inner {
        Some(i) if i.get("role").and_then(Value::as_str) == Some("assistant") => i,
        _ => return,
    };
    let content = match inner.get("content").and_then(Value::as_array) {
        Some(c) => c,
        None => return,
    };
    append_assistant_blocks(&parent_id, content, agent_tools);
}

fn explicit_parent(entry: &Value) -> Option<&str> {
    entry["parentToolUseID"]
        .as_str()
        .filter(|id| !id.is_empty())
}

// A fork repeats the launching call and receipt alongside the child's own blocks.
pub(crate) fn remove_inherited_dispatch(entry: &mut Value, launch: Option<&str>) {
    let explicit = explicit_parent(entry).map(str::to_owned);
    let Some(parent) = explicit.as_deref().or(launch).filter(|id| !id.is_empty()) else {
        return;
    };
    if let Some(blocks) = entry
        .pointer_mut("/message/content")
        .and_then(Value::as_array_mut)
    {
        blocks.retain(|block| match block["type"].as_str() {
            Some("tool_use") => block["id"] != parent,
            Some("tool_result") => block["tool_use_id"] != parent,
            _ => true,
        });
    }
}

/// Capture the agentId → parent tool_use_id mapping from a parent-JSONL user
/// entry whose tool_result corresponds to a Task/Agent dispatch.
pub(crate) fn capture_agent_id_mapping(entry: &Value, map: &mut HashMap<String, String>) {
    if entry.get("type").and_then(Value::as_str) != Some("user") {
        return;
    }
    let tur = tool_use_result(entry);
    let agent_id = match tur.and_then(|t| t.get("agentId")).and_then(Value::as_str) {
        Some(a) => a.to_string(),
        None => return,
    };
    let content = match entry
        .get("message")
        .and_then(|m| m.get("content"))
        .and_then(Value::as_array)
    {
        Some(c) => c,
        None => return,
    };
    for block in content {
        if block.get("type").and_then(Value::as_str) == Some("tool_result")
            && let Some(tuid) = block.get("tool_use_id").and_then(Value::as_str)
        {
            map.insert(agent_id, tuid.to_string());
            return;
        }
    }
}

pub(crate) fn collect_subagent_blocks(
    entry: &Value,
    agent_tools: &mut HashMap<String, Vec<MessageContent>>,
    results: &mut HashMap<String, MessageContent>,
    agents: &HashMap<String, String>,
) {
    let parent = explicit_parent(entry).or_else(|| {
        let agent = entry["agentId"].as_str().filter(|id| !id.is_empty())?;
        agents.get(agent).map(String::as_str)
    });
    let message = &entry["message"];
    match entry["type"].as_str() {
        Some("assistant") => {
            if let (Some(id), Some(content)) = (parent, message["content"].as_array()) {
                append_assistant_blocks(id, content, agent_tools);
            }
        }
        Some("user") => {
            for block in build_tool_result_blocks(entry, message, tool_use_result(entry)) {
                if let MessageContent::Node(MessageContentNode::ToolResult { tool_use_id, .. }) =
                    &block
                    && Some(tool_use_id.as_str()) != parent
                {
                    results.insert(tool_use_id.clone(), block);
                }
            }
        }
        _ => {}
    }
}

/// Inject subagent tool_result blocks after their matching tool_use in assistant messages.
pub(crate) fn attach_subagent_tool_results(
    messages: &mut [ChatMessage],
    results: &HashMap<String, MessageContent>,
) {
    for msg in messages.iter_mut() {
        if msg.r#type != ChatMessageType::Assistant {
            continue;
        }
        let mut new_content: Vec<MessageContent> = Vec::new();
        for block in msg.content.drain(..) {
            let tool_use_ref = match &block {
                MessageContent::Node(MessageContentNode::ToolUse {
                    id,
                    parent_tool_use_id,
                    ..
                }) => Some((id.clone(), parent_tool_use_id.clone())),
                _ => None,
            };
            new_content.push(block);
            if let Some((id, parent)) = tool_use_ref
                && let Some(MessageContent::Node(MessageContentNode::ToolResult {
                    tool_use_id,
                    content,
                    is_error,
                    denied,
                    interrupted,
                    structured_patch,
                    original_file,
                    modified_file,
                    images,
                    ..
                })) = results.get(&id)
            {
                new_content.push(MessageContent::Node(MessageContentNode::ToolResult {
                    tool_use_id: tool_use_id.clone(),
                    content: content.clone(),
                    is_error: *is_error,
                    denied: *denied,
                    interrupted: *interrupted,
                    structured_patch: structured_patch.clone(),
                    original_file: original_file.clone(),
                    modified_file: modified_file.clone(),
                    images: images.clone(),
                    parent_tool_use_id: parent,
                }));
            }
        }
        msg.content = new_content;
    }
}

pub fn inject_agent_children(
    messages: &mut [ChatMessage],
    agent_tools: &HashMap<String, Vec<MessageContent>>,
) {
    for msg in messages.iter_mut() {
        if msg.r#type != ChatMessageType::Assistant {
            continue;
        }
        let mut new_content: Vec<MessageContent> = Vec::new();
        for block in msg.content.drain(..) {
            let children_key = match &block {
                MessageContent::Node(MessageContentNode::ToolUse { id, name, .. })
                    if name == "Agent" || name == "Task" =>
                {
                    Some(id.clone())
                }
                _ => None,
            };
            new_content.push(block);
            if let Some(id) = children_key
                && let Some(children) = agent_tools.get(&id)
            {
                new_content.extend(children.iter().cloned());
            }
        }
        msg.content = new_content;
    }
}

#[cfg(test)]
#[path = "history_subagents_tests.rs"]
mod tests;

pub(crate) fn tool_use_result(entry: &Value) -> Option<&Value> {
    entry
        .get("toolUseResult")
        .or_else(|| entry.get("tool_use_result"))
}
