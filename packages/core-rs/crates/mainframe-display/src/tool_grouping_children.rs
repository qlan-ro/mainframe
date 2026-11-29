use super::*;

/// Slot in the partition pass: either a top-level part kept in place, or a marker
/// for a `_task_group` whose children are still being gathered into `groups`.
enum Slot {
    Part(Box<PartEntry>),
    Group(String),
}

/// Partitions a turn's parts into per-Task buckets: every part tagged with a
/// subagent tool-call's id nests under that Task as a `_task_group` child,
/// regardless of position — parallel Tasks interleave their children, and a
/// Task's children can arrive after unrelated main-agent parts. Untagged parts
/// stay top-level in order. A tag matching no Task in this turn is subagent
/// content whose parent is not visible here (nested-Task grandchildren) — it is
/// dropped, never rendered in the main flow. Categories are adapter-declared.
pub fn group_task_children(parts: &[PartEntry], categories: &ToolCategories) -> Vec<PartEntry> {
    let mut groups = initial_groups(parts, categories);
    let mut slots: Vec<Slot> = Vec::new();
    for part in parts {
        if let Some(tc) = part.as_tool_call()
            && truthy(tc.parent_tool_use_id).is_none()
            && groups.contains_key(tc.tool_call_id)
        {
            slots.push(Slot::Group(tc.tool_call_id.to_string()));
            continue;
        }
        if let Some(parent) = truthy_str(part.parent_tool_use_id()) {
            // An unknown parent (no matching Task in this turn) drops the part.
            if let Some(group) = groups.get_mut(parent) {
                group.children.push(part.clone());
            }
            continue;
        }
        slots.push(Slot::Part(Box::new(part.clone())));
    }

    // A Task always renders as a `_task_group`, even with zero gathered
    // children — the TaskCard handles an empty `children` list.
    slots
        .into_iter()
        .map(|slot| match slot {
            Slot::Part(p) => *p,
            Slot::Group(id) => match groups.get(&id) {
                Some(group) => PartEntry::TaskGroup(group.clone()),
                // Unreachable: Group(id) is only pushed when `groups` has `id`.
                None => PartEntry::Text {
                    text: String::new(),
                    parent_tool_use_id: None,
                },
            },
        })
        .collect()
}

fn initial_groups(
    parts: &[PartEntry],
    categories: &ToolCategories,
) -> HashMap<String, TaskGroupEntry> {
    let mut groups: HashMap<String, TaskGroupEntry> = HashMap::new();
    let parents: std::collections::HashSet<_> = parts
        .iter()
        .filter_map(PartEntry::parent_tool_use_id)
        .collect();
    for part in parts {
        if let Some(tc) = part.as_tool_call()
            && truthy(tc.parent_tool_use_id).is_none()
            && (is_subagent_tool(tc.tool_name, categories)
                || (tc.tool_name == "SendMessage" && parents.contains(tc.tool_call_id)))
        {
            groups.insert(
                tc.tool_call_id.to_string(),
                TaskGroupEntry {
                    tool_call_id: tc.tool_call_id.to_string(),
                    task_args: tc.args.clone(),
                    children: Vec::new(),
                    result: tc.result.clone(),
                    is_error: tc.is_error,
                    parent_tool_use_id: None,
                },
            );
        }
    }

    groups
}
