//! The parts a turn's display content is regrouped as. They borrow tool inputs
//! and passed-through content, so moving a part between groups copies neither.

use std::borrow::Cow;
use std::collections::HashMap;

use mainframe_types::display::{DisplayContent, ToolCategory};
use serde_json::Value;

/// One tool call collected into an explore group or a task-progress feed.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ToolGroupItem<'a> {
    pub(crate) tool_name: String,
    pub(crate) tool_call_id: String,
    pub(crate) args: &'a HashMap<String, Value>,
    pub(crate) parent_tool_use_id: Option<String>,
}

/// Consecutive explore tools collapsed into one expandable group card.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ToolGroupEntry<'a> {
    pub(crate) tool_call_id: String,
    pub(crate) items: Vec<ToolGroupItem<'a>>,
    pub(crate) parent_tool_use_id: Option<String>,
}

/// A subagent (Task) tool plus every part tagged with its tool_use id.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct TaskGroupEntry<'a> {
    pub(crate) tool_call_id: String,
    pub(crate) task_args: &'a HashMap<String, Value>,
    pub(crate) children: Vec<PartEntry<'a>>,
}

/// Task-progress tools accumulated into one progress feed entry per parent.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct TaskProgressEntry<'a> {
    pub(crate) tool_call_id: String,
    pub(crate) items: Vec<ToolGroupItem<'a>>,
    pub(crate) parent_tool_use_id: Option<String>,
}

/// A tool call's result is not carried here: the display conversion
/// re-reads it from the original content by tool call id.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum PartEntry<'a> {
    ToolCall {
        tool_call_id: String,
        tool_name: String,
        args: &'a HashMap<String, Value>,
        category: Option<ToolCategory>,
        parent_tool_use_id: Option<String>,
    },
    Text {
        text: Cow<'a, str>,
        parent_tool_use_id: Option<String>,
    },
    /// Non-groupable content (thinking, image, …) carried through in-place.
    Passthrough {
        content: &'a DisplayContent,
        parent_tool_use_id: Option<String>,
    },
    ToolGroup(ToolGroupEntry<'a>),
    TaskGroup(TaskGroupEntry<'a>),
    TaskProgress(TaskProgressEntry<'a>),
}

/// Borrowed view of a `PartEntry::ToolCall`'s fields, used by the grouping scan.
pub(super) struct ToolCallRef<'p, 'a> {
    pub(super) tool_call_id: &'p str,
    pub(super) tool_name: &'p str,
    pub(super) args: &'a HashMap<String, Value>,
    pub(super) category: Option<ToolCategory>,
    pub(super) parent_tool_use_id: &'p Option<String>,
}

impl<'a> PartEntry<'a> {
    pub(super) fn as_tool_call(&self) -> Option<ToolCallRef<'_, 'a>> {
        match self {
            PartEntry::ToolCall {
                tool_call_id,
                tool_name,
                args,
                category,
                parent_tool_use_id,
            } => Some(ToolCallRef {
                tool_call_id,
                tool_name,
                args,
                category: *category,
                parent_tool_use_id,
            }),
            _ => None,
        }
    }

    /// Every `PartEntry` variant carries an optional `parentToolUseId`.
    pub(super) fn parent_tool_use_id(&self) -> Option<&str> {
        match self {
            PartEntry::ToolCall {
                parent_tool_use_id, ..
            }
            | PartEntry::Text {
                parent_tool_use_id, ..
            }
            | PartEntry::Passthrough {
                parent_tool_use_id, ..
            } => parent_tool_use_id.as_deref(),
            PartEntry::ToolGroup(e) => e.parent_tool_use_id.as_deref(),
            PartEntry::TaskGroup(_) => None,
            PartEntry::TaskProgress(e) => e.parent_tool_use_id.as_deref(),
        }
    }
}
