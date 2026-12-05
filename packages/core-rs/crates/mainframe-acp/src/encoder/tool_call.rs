use mainframe_types::command_execution::CommandExecutionMetadata;
use mainframe_types::tool_call_timing::ToolCallTiming;

use super::*;

/// Flatten a `tool_group` in place, stamping the daemon's membership on each
/// visible member: the first visible member's id doubles as the group id.
pub(super) fn encode_tool_group(
    calls: &[DisplayContent],
    container: &Container<'_>,
    out: &mut Vec<EncodedItem>,
) {
    let group_id = calls.iter().find_map(|call| match call {
        DisplayContent::Node(DisplayNode::ToolCall { id, category, .. })
            if *category != ToolCategory::Hidden =>
        {
            Some(id.clone())
        }
        _ => None,
    });
    for (index, call) in calls.iter().enumerate() {
        let mut source_container = container.clone();
        source_container.path.push(index);
        if let DisplayContent::Node(node) = call {
            out.extend(visible_tool_call(
                node,
                &source_container,
                group_id.as_deref(),
            ));
        }
    }
}

/// The item for a `ToolCall` node, or `None` for any other node and for a
/// hidden-category call, which is never encoded.
pub(super) fn visible_tool_call(
    node: &DisplayNode,
    container: &Container<'_>,
    group_id: Option<&str>,
) -> Option<EncodedItem> {
    let DisplayNode::ToolCall {
        id,
        name,
        input,
        category,
        result,
        timing,
        command_execution,
        ..
    } = node
    else {
        return None;
    };
    (*category != ToolCategory::Hidden).then(|| {
        tool_call_item(ToolCallInput {
            id,
            name,
            input,
            category: *category,
            result,
            container,
            group_id,
            timing: *timing,
            command_execution,
        })
    })
}

fn category_to_kind(category: ToolCategory) -> ToolKind {
    match category {
        ToolCategory::Explore => ToolKind::Search,
        ToolCategory::Progress => ToolKind::Execute,
        ToolCategory::Subagent => ToolKind::Think,
        ToolCategory::Hidden | ToolCategory::Default => ToolKind::Other,
    }
}

/// ACP has no refused status: a refused call is `failed`, with `toolDenied`
/// saying it never ran (#563).
fn denied(result: &Option<ToolCallResult>) -> Option<bool> {
    result.as_ref().is_some_and(|r| r.denied).then_some(true)
}

fn status_for(result: &Option<ToolCallResult>, container: &Container<'_>) -> ToolCallStatus {
    let cancelled = presentation::source(container).is_some_and(|source| {
        source.presentation.state
            == mainframe_types::transcript_presentation::PresentationState::Cancelled
    });
    match result {
        Some(r) if cancelled && r.interrupted => ToolCallStatus::Cancelled,
        None => ToolCallStatus::InProgress,
        Some(r) if r.is_error => ToolCallStatus::Failed,
        Some(_) => ToolCallStatus::Completed,
    }
}

pub(super) struct ToolCallInput<'a> {
    pub(super) id: &'a str,
    pub(super) name: &'a str,
    pub(super) input: &'a HashMap<String, Value>,
    pub(super) category: ToolCategory,
    pub(super) result: &'a Option<ToolCallResult>,
    pub(super) container: &'a Container<'a>,
    pub(super) group_id: Option<&'a str>,
    pub(super) timing: Option<ToolCallTiming>,
    pub(super) command_execution: &'a Option<Box<CommandExecutionMetadata>>,
}

pub(super) fn tool_call_item(
    ToolCallInput {
        id,
        name,
        input,
        category,
        result,
        container,
        group_id,
        timing,
        command_execution,
    }: ToolCallInput<'_>,
) -> EncodedItem {
    EncodedItem::ToolCall {
        id: format!("tool:{id}"),
        title: name.to_string(),
        kind: category_to_kind(category),
        status: status_for(result, container),
        raw_input: json!(input),
        content: result_content(name, input, result),
        meta: wrap_meta(ItemMeta {
            source_tool_call_id: Some(id.to_string()),
            tool_denied: denied(result),
            group_id: group_id.map(str::to_string),
            tool_call_timing: timing,
            command_execution: command_execution.as_deref().cloned(),
            presentation_sources: presentation::whole(container),
            ..container.base_meta()
        }),
    }
}

/// `agent_id` doubles as the task group's stable id — it is the unique tool_use
/// id the subagent-launching tool call carried, not a synthesized value such as
/// the description. `subagent: true` marks that `title` is the task
/// description, not a tool name.
pub(super) fn task_group_item(
    agent_id: &str,
    task_args: &HashMap<String, Value>,
    result: &Option<ToolCallResult>,
    container: &Container<'_>,
    timing: Option<ToolCallTiming>,
) -> EncodedItem {
    let title = task_args
        .get("description")
        .and_then(Value::as_str)
        .unwrap_or("Subagent task")
        .to_string();
    EncodedItem::ToolCall {
        id: format!("tool:{agent_id}"),
        title,
        kind: ToolKind::Think,
        status: status_for(result, container),
        raw_input: json!(task_args),
        content: result_content("Task", task_args, result),
        meta: wrap_meta(ItemMeta {
            source_tool_call_id: Some(agent_id.to_string()),
            tool_denied: denied(result),
            subagent: Some(true),
            tool_call_timing: timing,
            presentation_sources: presentation::whole(container),
            ..container.base_meta()
        }),
    }
}
