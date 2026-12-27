use super::*;

/// Slot in the partition pass: either a top-level part kept in place, or a marker
/// for a `_task_group` whose children are still being gathered into `groups`.
enum Slot<'a> {
    Part(Box<PartEntry<'a>>),
    Group(String),
}

/// Partitions a turn's parts into per-Task buckets: every part tagged with a
/// subagent tool-call's id nests under that Task as a `_task_group` child,
/// regardless of position — parallel Tasks interleave their children, and a
/// Task's children can arrive after unrelated main-agent parts. Untagged parts
/// stay top-level in order. A tag matching no Task in this turn is subagent
/// content whose parent is not visible here (nested-Task grandchildren) — it is
/// dropped, never rendered in the main flow. Categories are adapter-declared.
pub(crate) fn group_task_children<'a>(
    parts: &[PartEntry<'a>],
    categories: &ToolCategories,
) -> Vec<PartEntry<'a>> {
    let mut groups = initial_groups(parts, categories);
    let mut slots: Vec<Slot<'a>> = Vec::new();
    for part in parts {
        if let Some(tc) = part.as_tool_call()
            && with_parent_id(tc.parent_tool_use_id).is_none()
            && groups.contains_key(tc.tool_call_id)
        {
            slots.push(Slot::Group(tc.tool_call_id.to_string()));
            continue;
        }
        if let Some(parent) = part.parent_tool_use_id().filter(|id| !id.is_empty()) {
            // An unknown parent (no matching Task in this turn) drops the part.
            if let Some(group) = groups.get_mut(parent) {
                group.children.push(part.clone());
            }
            continue;
        }
        slots.push(Slot::Part(Box::new(part.clone())));
    }

    // A Task always renders as a `_task_group`, even with zero gathered
    // children — the TaskCard handles an empty `children` list. A Task id
    // repeated in one turn renders once, at its first position.
    slots
        .into_iter()
        .filter_map(|slot| match slot {
            Slot::Part(p) => Some(*p),
            Slot::Group(id) => groups.remove(&id).map(PartEntry::TaskGroup),
        })
        .collect()
}

fn initial_groups<'a>(
    parts: &[PartEntry<'a>],
    categories: &ToolCategories,
) -> HashMap<String, TaskGroupEntry<'a>> {
    let mut groups: HashMap<String, TaskGroupEntry<'a>> = HashMap::new();
    let parents: std::collections::HashSet<_> = parts
        .iter()
        .filter_map(PartEntry::parent_tool_use_id)
        .collect();
    for part in parts {
        if let Some(tc) = part.as_tool_call()
            && with_parent_id(tc.parent_tool_use_id).is_none()
            && (is_subagent_tool(tc.tool_name, categories)
                || (tc.tool_name == "SendMessage" && parents.contains(tc.tool_call_id)))
        {
            groups.insert(
                tc.tool_call_id.to_string(),
                TaskGroupEntry {
                    tool_call_id: tc.tool_call_id.to_string(),
                    task_args: tc.args,
                    children: Vec::new(),
                },
            );
        }
    }
    groups
}
