//! Adapter-agnostic: post-processes a flat `PartEntry` list
//! into virtual group wrappers — explore runs collapse into `_tool_group`,
//! hidden tools are dropped, task-progress tools accumulate into one
//! `_task_progress` per parent, and subagent children nest under a `_task_group`.
//! Operates only on the neutral `DisplayContent`/`ToolCategories` types; no
//! Claude shapes.

use std::collections::HashMap;

use mainframe_types::display::ToolCategories;

use crate::display_helpers::with_parent_id;
use crate::hidden_boundary::{HiddenBoundary, paragraph_break};
use crate::tool_categorization::{
    is_explore_tool, is_hidden_tool_part, is_subagent_tool, is_task_progress_tool,
};

fn group_item_from<'a>(tc: &ToolCallRef<'_, 'a>) -> ToolGroupItem<'a> {
    ToolGroupItem {
        tool_name: tc.tool_name.to_string(),
        tool_call_id: tc.tool_call_id.to_string(),
        args: tc.args,
        parent_tool_use_id: with_parent_id(tc.parent_tool_use_id),
    }
}

/// One progress feed accumulator per `parentToolUseId` (the raw key — `None` for
/// the main agent, distinct from `Some("")`). `insert_index` anchors the splice
/// position at `result.len()` when the parent's first progress tool is seen.
struct ProgressBucket<'a> {
    key: Option<String>,
    insert_index: usize,
    items: Vec<ToolGroupItem<'a>>,
}

/// Accumulate a progress tool into its parent's bucket, anchoring the bucket's
/// insert position at the first one seen. Shared by the main loop and the
/// explore look-ahead.
fn collect_task_item<'a>(
    buckets: &mut Vec<ProgressBucket<'a>>,
    result_len: usize,
    tc: &ToolCallRef<'_, 'a>,
) {
    let key = tc.parent_tool_use_id.clone();
    let pos = match buckets.iter().position(|b| b.key == key) {
        Some(i) => i,
        None => {
            buckets.push(ProgressBucket {
                key,
                insert_index: result_len,
                items: Vec::new(),
            });
            buckets.len() - 1
        }
    };
    buckets[pos].items.push(group_item_from(tc));
}

/// Post-processes parts to group consecutive explore tools, suppress hidden
/// tools, and accumulate task-progress tools into one `_task_progress` entry per
/// parent. Categories are adapter-declared — pass the adapter's `ToolCategories`.
///
/// A dropped hidden tool call still leaves a paragraph boundary for the text
/// that follows it (`hidden_boundary.rs`) — the encoder itself is
/// unchanged and still concatenates adjacent text leaves with no separator.
pub(crate) fn group_tool_call_parts<'a>(
    parts: &[PartEntry<'a>],
    categories: &ToolCategories,
) -> Vec<PartEntry<'a>> {
    let mut result: Vec<PartEntry<'a>> = Vec::new();
    // Progress tools accumulate per parentToolUseId (None = main agent), so a
    // subagent's progress feed stays single-parented and can nest inside its
    // task group instead of merging with the main agent's into one mixed entry.
    let mut buckets: Vec<ProgressBucket<'a>> = Vec::new();
    let mut boundary = HiddenBoundary::new();
    let mut i = 0usize;
    let resumes = parts
        .iter()
        .filter_map(PartEntry::as_tool_call)
        .filter(|call| call.tool_name == "SendMessage")
        .map(|call| call.tool_call_id)
        .collect::<std::collections::HashSet<_>>();

    while i < parts.len() {
        let part = &parts[i];
        i = match part.as_tool_call() {
            Some(tc)
                if tc
                    .parent_tool_use_id
                    .as_deref()
                    .is_some_and(|id| resumes.contains(id)) =>
            {
                if !is_hidden_tool_part(tc.tool_name, tc.category, categories) {
                    result.push(part.clone());
                }
                boundary.clear();
                i + 1
            }
            Some(tc) => dispatch_tool_call_part(
                parts,
                i,
                &tc,
                categories,
                &mut result,
                &mut buckets,
                &mut boundary,
            ),
            None => {
                push_non_tool_part(&mut result, &buckets, &mut boundary, part.clone());
                i + 1
            }
        };
    }

    splice_progress_entries(&mut result, buckets);
    result
}

/// Dispatches the `ToolCall` part at `parts[i]`: accumulates a progress tool
/// (checked first — the V2 task tools are both `hidden` and `progress`, and
/// progress must win or they'd be dropped), drops a hidden tool while
/// recording the paragraph boundary its drop leaves behind, collects an
/// explore run, or passes a visible tool call through. Every branch but the
/// hidden drop clears the pending boundary. Returns the index of the next
/// unconsumed part.
fn dispatch_tool_call_part<'a>(
    parts: &[PartEntry<'a>],
    i: usize,
    tc: &ToolCallRef<'_, 'a>,
    categories: &ToolCategories,
    result: &mut Vec<PartEntry<'a>>,
    buckets: &mut Vec<ProgressBucket<'a>>,
    boundary: &mut HiddenBoundary,
) -> usize {
    if is_task_progress_tool(tc.tool_name, categories) {
        collect_task_item(buckets, result.len(), tc);
        return i + 1;
    }
    if is_hidden_tool_part(tc.tool_name, tc.category, categories) {
        boundary.mark_hidden_drop(tc.parent_tool_use_id.clone());
        return i + 1;
    }
    if is_explore_tool(tc.tool_name, categories) {
        let next = collect_explore_run(parts, i, result, categories, buckets);
        // The run always pushes a visible item, so text on either side is
        // already in separate segments — no boundary needed.
        boundary.clear();
        return next;
    }
    // Everything else passes through
    boundary.clear();
    result.push(parts[i].clone());
    i + 1
}

/// Pushes a non-tool-call part (`Text` or `Passthrough`), applying a pending
/// hidden-call paragraph break to qualifying text first. The break applies
/// only when: a boundary is pending for this text's parent; the last pushed
/// entry is a same-parent, non-whitespace `Text`; and no progress bucket will
/// be spliced at the current position (`splice_progress_entries` already
/// separates that case). An empty incoming text leaves the boundary pending
/// for a later push; every other push clears it.
fn push_non_tool_part<'a>(
    result: &mut Vec<PartEntry<'a>>,
    buckets: &[ProgressBucket<'a>],
    boundary: &mut HiddenBoundary,
    part: PartEntry<'a>,
) {
    let PartEntry::Text {
        text,
        parent_tool_use_id,
    } = part
    else {
        boundary.clear();
        result.push(part);
        return;
    };
    if text.is_empty() {
        result.push(PartEntry::Text {
            text,
            parent_tool_use_id,
        });
        return;
    }

    let tail = match result.last() {
        Some(PartEntry::Text {
            text: t,
            parent_tool_use_id: p,
        }) if *p == parent_tool_use_id && !t.trim().is_empty() => Some(t.as_ref()),
        _ => None,
    };
    let can_break = boundary.pending_for(&parent_tool_use_id)
        && tail.is_some()
        && !buckets.iter().any(|b| b.insert_index == result.len());

    let text = match (can_break, tail) {
        (true, Some(tail)) => format!("{}{text}", "\n".repeat(paragraph_break(tail, &text))).into(),
        _ => text,
    };

    boundary.clear();
    result.push(PartEntry::Text {
        text,
        parent_tool_use_id,
    });
}

/// Collects the run of consecutive explore tools starting at `start` into a
/// `_tool_group` (pushed bare when the run has one member) and returns the index
/// of the first part after the run. A part whose `parentToolUseId` differs from
/// the run's first tool ends the run, so a subagent's explore burst never merges
/// with the main agent's (or another subagent's) adjacent tools.
fn collect_explore_run<'a>(
    parts: &[PartEntry<'a>],
    start: usize,
    result: &mut Vec<PartEntry<'a>>,
    categories: &ToolCategories,
    buckets: &mut Vec<ProgressBucket<'a>>,
) -> usize {
    // Caller guarantees `parts[start]` is an explore tool-call.
    let Some(first) = parts[start].as_tool_call() else {
        result.push(parts[start].clone());
        return start + 1;
    };
    let run_parent: Option<String> = first.parent_tool_use_id.clone();
    let mut group = vec![group_item_from(&first)];
    let first_id = first.tool_call_id.to_string();
    let mut j = start + 1;
    while j < parts.len() {
        let next = match parts[j].as_tool_call() {
            Some(next) => next,
            None => break,
        };
        if *next.parent_tool_use_id != run_parent {
            break;
        }
        if is_explore_tool(next.tool_name, categories) {
            group.push(group_item_from(&next));
        } else if is_task_progress_tool(next.tool_name, categories) {
            // A progress tool inside the run is accumulated, not dropped.
            collect_task_item(buckets, result.len(), &next);
        } else if !is_hidden_tool_part(next.tool_name, next.category, categories) {
            break;
        }
        // hidden tools within the run are skipped
        j += 1;
    }

    if group.len() >= 2 {
        result.push(PartEntry::ToolGroup(ToolGroupEntry {
            tool_call_id: first_id,
            items: group,
            parent_tool_use_id: with_parent_id(&run_parent),
        }));
    } else {
        // run of one → push the original part unchanged.
        result.push(parts[start].clone());
    }
    j
}

/// Splices one `_task_progress` entry per parent bucket into `result`, each at
/// the position where that parent's first progress tool was seen. Ascending
/// insert order with an offset keeps every recorded index valid as earlier
/// splices shift the vec. `sort_by` is stable, so buckets sharing an insert
/// index keep their first-seen order.
fn splice_progress_entries<'a>(
    result: &mut Vec<PartEntry<'a>>,
    mut buckets: Vec<ProgressBucket<'a>>,
) {
    buckets.sort_by_key(|b| b.insert_index);
    let mut offset = 0usize;
    for bucket in buckets {
        let Some(first_id) = bucket.items.first().map(|it| it.tool_call_id.clone()) else {
            continue;
        };
        let entry = PartEntry::TaskProgress(TaskProgressEntry {
            tool_call_id: first_id,
            parent_tool_use_id: with_parent_id(&bucket.key),
            items: bucket.items,
        });
        result.insert(bucket.insert_index + offset, entry);
        offset += 1;
    }
}

#[path = "tool_grouping_children.rs"]
mod children;
#[path = "tool_grouping_parts.rs"]
mod parts;
pub(crate) use children::group_task_children;
use parts::ToolCallRef;
pub(crate) use parts::{
    PartEntry, TaskGroupEntry, TaskProgressEntry, ToolGroupEntry, ToolGroupItem,
};
