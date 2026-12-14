//! The updates that show a task: a terminal for a shell, a tool call Mainframe
//! starts for other work, and each one's end or withdrawn control.

use mainframe_types::acp::extensions::{
    BACKGROUND_TASK_META_KEY, ITEM_CREATED_META_KEY, MAINFRAME_META_NAMESPACE,
};
use mainframe_types::acp::tool_call::{ToolCallStatus, ToolCallUpdate, ToolKind};
use mainframe_types::acp::update::{
    CancelCapabilities, SessionUpdate, SubagentUpdate, TerminalExitStatus, TerminalOutput,
    TerminalUpdate,
};
use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus};
use serde_json::{Value, json};

use super::Shape;
use super::facts::encode;
use crate::stream::merge_namespace;

/// A shell's first update: its command, the output kept so far, and its stop.
pub(super) fn terminal(
    task: &BackgroundTask,
    output: Option<&[u8]>,
    cancellable: bool,
) -> SessionUpdate {
    let description = (!task.description.is_empty()).then(|| task.description.clone());
    SessionUpdate::TerminalUpdate(TerminalUpdate {
        terminal_id: task.id.clone(),
        command: (!task.command.is_empty()).then(|| Some(task.command.clone())),
        output: output.map(|bytes| {
            Some(TerminalOutput {
                data: encode(bytes),
            })
        }),
        capabilities: cancellable.then(|| Some(CancelCapabilities::cancellable())),
        meta: description.map(|text| Some(merge_namespace(None, json!({ "description": text })))),
        ..TerminalUpdate::default()
    })
}

/// The tool call for work learned of after its launching call returned.
pub(super) fn call(task: &BackgroundTask, cancellable: bool) -> SessionUpdate {
    let title = [&task.description, &task.command]
        .into_iter()
        .find(|text| !text.is_empty())
        .cloned()
        .unwrap_or_else(|| "Background task".to_string());
    SessionUpdate::ToolCallUpdate(ToolCallUpdate {
        title: Some(Some(title)),
        kind: Some(Some(ToolKind::Other)),
        status: Some(Some(ToolCallStatus::InProgress)),
        capabilities: cancellable.then(|| Some(CancelCapabilities::cancellable())),
        meta: Some(Some(merge_namespace(
            None,
            json!({ ITEM_CREATED_META_KEY: true, BACKGROUND_TASK_META_KEY: marker(task) }),
        ))),
        ..patch(&super::call_id(&task.id))
    })
}

/// A child's stop: offered with the task it stops, or withdrawn with it.
pub(super) fn child_stop(child: &str, task: Option<&BackgroundTask>) -> SessionUpdate {
    let meta = match task {
        Some(task) => merge_namespace(None, json!({ BACKGROUND_TASK_META_KEY: marker(task) })),
        None => json!({ MAINFRAME_META_NAMESPACE: null }),
    };
    SessionUpdate::SubagentUpdate(SubagentUpdate {
        session_id: child.to_string(),
        capabilities: Some(task.map(|_| CancelCapabilities::cancellable())),
        meta: Some(Some(meta)),
        ..SubagentUpdate::default()
    })
}

fn marker(task: &BackgroundTask) -> Value {
    json!({ "taskId": task.id, "kind": task.kind })
}

/// The reported end: a terminal's exit (its code is not reported, only how
/// the task ended) or a tool call's final status.
pub(super) fn ended(shape: Shape, task: &BackgroundTask, cancellable: bool) -> SessionUpdate {
    let capabilities = cancellable.then_some(None);
    let outcome = json!({ "status": task.status, "summary": task.summary });
    match shape {
        Shape::Terminal => SessionUpdate::TerminalUpdate(TerminalUpdate {
            terminal_id: task.id.clone(),
            exit_status: Some(Some(TerminalExitStatus {
                meta: Some(merge_namespace(None, outcome)),
                ..TerminalExitStatus::default()
            })),
            capabilities,
            ..TerminalUpdate::default()
        }),
        Shape::Call | Shape::Child(_) => SessionUpdate::ToolCallUpdate(ToolCallUpdate {
            status: Some(Some(final_status(task.status))),
            capabilities,
            raw_output: task
                .summary
                .clone()
                .map(|summary| Some(Value::String(summary))),
            ..patch(&super::call_id(&task.id))
        }),
    }
}

/// The item's stop is no longer available.
pub(super) fn uncancellable(shape: Shape, task: &BackgroundTask) -> SessionUpdate {
    match shape {
        Shape::Terminal => SessionUpdate::TerminalUpdate(TerminalUpdate {
            terminal_id: task.id.clone(),
            capabilities: Some(None),
            ..TerminalUpdate::default()
        }),
        Shape::Call | Shape::Child(_) => SessionUpdate::ToolCallUpdate(ToolCallUpdate {
            capabilities: Some(None),
            ..patch(&super::call_id(&task.id))
        }),
    }
}

fn patch(id: &str) -> ToolCallUpdate {
    ToolCallUpdate {
        tool_call_id: id.to_string(),
        title: None,
        kind: None,
        status: None,
        content: None,
        locations: None,
        raw_input: None,
        raw_output: None,
        capabilities: None,
        meta: None,
    }
}

fn final_status(status: BackgroundTaskStatus) -> ToolCallStatus {
    match status {
        BackgroundTaskStatus::Completed | BackgroundTaskStatus::Running => {
            ToolCallStatus::Completed
        }
        BackgroundTaskStatus::Failed => ToolCallStatus::Failed,
        BackgroundTaskStatus::Stopped => ToolCallStatus::Cancelled,
    }
}
