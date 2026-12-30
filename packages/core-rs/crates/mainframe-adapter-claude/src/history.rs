use std::collections::{HashMap, HashSet};
use std::path::Path;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::context::SkillFileEntry;
use serde_json::Value;

use crate::history_converters::{
    convert_history_entry, synthesize_command_error, synthesize_skill_loaded_from_user_entry,
};
use crate::history_subagents::{
    attach_subagent_tool_results, capture_agent_id_mapping, collect_agent_progress_tools,
    collect_subagent_assistant_blocks, collect_subagent_tool_results, inject_agent_children,
};
use crate::skill_path::{SkillLookup, resolve_skill_path};
use crate::transcript::{SessionJsonlPath, get_session_jsonl_path, locate_claude_transcript};
use mainframe_types::transcript::TranscriptLocation;

fn is_strict_true(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true)))
}

#[path = "history_reader.rs"]
mod reader;
use reader::visit_lines;
#[path = "history_parallel_budget.rs"]
mod budget;
#[path = "history_parallel.rs"]
mod parallel;

pub struct DiscoveredFiles {
    pub primary_path: String,
    pub all_files: Vec<String>,
    pub subagent_files: HashSet<String>,
    pub complete: bool,
}

impl DiscoveredFiles {
    pub(crate) fn parent_files(&self) -> impl Iterator<Item = &String> {
        self.all_files
            .iter()
            .take(1)
            .map(|_| &self.primary_path)
            .chain(
                self.all_files.iter().filter(|path| {
                    *path != &self.primary_path && !self.subagent_files.contains(*path)
                }),
            )
    }

    fn missing(primary_path: String) -> Self {
        Self {
            primary_path,
            all_files: Vec::new(),
            subagent_files: HashSet::new(),
            complete: false,
        }
    }
}

pub async fn load_history(
    session_id: &str,
    project_path: &str,
    session_file_path: Option<&str>,
) -> Result<Vec<ChatMessage>, mainframe_adapter_api::AdapterError> {
    load_history_with_index(session_id, project_path, session_file_path, None).await
}

pub(crate) async fn load_history_with_index(
    session_id: &str,
    project_path: &str,
    session_file_path: Option<&str>,
    index: Option<&crate::history_source_index::HistorySourceIndex>,
) -> Result<Vec<ChatMessage>, mainframe_adapter_api::AdapterError> {
    let discovered = history_discovery::discover_indexed_session_files(
        session_id,
        project_path,
        session_file_path,
        index,
    )
    .await;
    load_discovered_history(
        session_id,
        &discovered,
        Some(project_path),
        &get_session_jsonl_path(session_id, project_path).project_dir,
        true,
    )
    .await
    .map(|(messages, _)| messages)
}
pub async fn load_history_in_dir(
    session_id: &str,
    project_dir: &str,
) -> Result<Vec<ChatMessage>, mainframe_adapter_api::AdapterError> {
    load_history_in_dir_with_index(session_id, project_dir, None).await
}

pub(crate) async fn load_history_in_dir_with_index(
    session_id: &str,
    project_dir: &str,
    index: Option<&crate::history_source_index::HistorySourceIndex>,
) -> Result<Vec<ChatMessage>, mainframe_adapter_api::AdapterError> {
    let discovered =
        history_discovery::discover_indexed_files_in_dir(session_id, project_dir, index).await;
    load_discovered_history(session_id, &discovered, None, project_dir, true)
        .await
        .map(|(messages, _)| messages)
}

// A fork repeats the launching call and receipt alongside the child's own blocks.
fn remove_inherited_dispatch(entry: &mut Value, launch: Option<&str>) {
    let explicit = entry["parentToolUseID"]
        .as_str()
        .filter(|id| !id.is_empty())
        .map(str::to_owned);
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

#[path = "history_child.rs"]
mod history_child;
pub(crate) use history_child::load as load_child;

/// A workflow agent's transcript (`subagents/workflows/<runId>/agent-<id>.jsonl`),
/// converted as a sub-agent's is. A missing file is an error.
pub async fn load_workflow_agent(
    path: std::path::PathBuf,
) -> Result<std::sync::Arc<Vec<ChatMessage>>, mainframe_adapter_api::AdapterError> {
    let path = path.to_string_lossy().into_owned();
    run_history_worker(move || history_child::read(path)).await?
}
#[path = "history_agent_facts.rs"]
pub(crate) mod history_agent_facts;
#[path = "history_worker.rs"]
pub(crate) mod history_worker;
pub(crate) use history_worker::history_window_eligible;
pub(crate) use history_worker::{load_discovered_history, load_history_window};

pub(crate) async fn run_history_worker<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, mainframe_adapter_api::AdapterError> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(worker_error)
}

pub(crate) fn worker_error(_: tokio::task::JoinError) -> mainframe_adapter_api::AdapterError {
    mainframe_adapter_api::AdapterError::Unavailable("Claude history worker failed")
}

pub(crate) async fn source_stamps(
    files: &[String],
) -> Option<Vec<mainframe_adapter_api::HistoryDependency>> {
    let mut stamps = Vec::new();
    for file in files {
        stamps.push(mainframe_adapter_api::HistoryDependency::capture(file.into()).await?);
    }
    stamps.sort_by(|a, b| a.path.cmp(&b.path));
    Some(stamps)
}

#[path = "history_discovery.rs"]
pub(crate) mod history_discovery;
#[cfg(test)]
#[path = "history_tests.rs"]
mod tests;
pub(crate) use history_discovery::*;
#[path = "history_paths.rs"]
mod history_paths;
pub(crate) use history_paths::*;
#[path = "history_task_calls.rs"]
mod history_task_calls;
pub(crate) use history_task_calls::read_task_events;
#[path = "history_prompt_groups.rs"]
pub(crate) mod history_prompt_groups;
use history_prompt_groups::PromptGroups;

#[path = "history_load.rs"]
mod load;
use load::HistoryLoad;

#[cfg(test)]
#[path = "history_fork_tests.rs"]
mod fork_tests;
#[cfg(test)]
#[path = "history_queue_tests.rs"]
mod history_queue_tests;
#[cfg(test)]
#[path = "history_parallel_budget_tests.rs"]
mod parallel_budget_tests;
#[cfg(test)]
#[path = "history_parallel_fixture.rs"]
mod parallel_fixture;
#[cfg(test)]
#[path = "history_parallel_tests.rs"]
mod parallel_tests;
