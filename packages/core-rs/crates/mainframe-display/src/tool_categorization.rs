//! Adapter-declared tool categorization. Adapter-agnostic: operates purely on the
//! neutral `ToolCategories` sets from `mainframe-types`.

use mainframe_types::display::{ToolCategories, ToolCategory};

pub(crate) fn is_explore_tool(name: &str, categories: &ToolCategories) -> bool {
    categories.explore.contains(name)
}

pub(crate) fn is_hidden_tool(name: &str, categories: &ToolCategories) -> bool {
    categories.hidden.contains(name)
}

pub(crate) fn is_hidden_tool_part(
    name: &str,
    category: Option<ToolCategory>,
    categories: &ToolCategories,
) -> bool {
    if name == "AskUserQuestion"
        && let Some(category) = category
    {
        return category == ToolCategory::Hidden;
    }
    is_hidden_tool(name, categories)
}

pub(crate) fn is_task_progress_tool(name: &str, categories: &ToolCategories) -> bool {
    categories.progress.contains(name)
}

pub(crate) fn is_subagent_tool(name: &str, categories: &ToolCategories) -> bool {
    categories.subagent.contains(name)
}
