//! Complete history loading and child-thread reconstruction.

use std::sync::Arc;

use mainframe_adapter_api::AdapterError;
use mainframe_types::chat::ChatMessage;
use serde_json::json;

use crate::image_generation_history::HistoryImages;
use crate::jsonrpc::JsonRpcClient;
use crate::presentation_history::convert_turns;
#[path = "history_children.rs"]
mod children;
use crate::session::CodexScanDeps;
use crate::thread_registry::lookup_agent_metadata_with;
use crate::types::{ThreadItem, ThreadReadTurn};
pub(crate) use children::Children;
use children::load_children;
use mainframe_adapter_api::HistoryDependency;

/// An unsent fork's `load_history` reads the *source* thread through its pinned
/// `last_turn_id`, inclusive — everything after stays invisible until the
/// fork's own first turn actually inherits it via `thread/fork`. A cap id
/// absent from the source (fork point retired, or a stale pin) keeps every turn
/// rather than silently emptying the transcript. Pure and unit-testable, split
/// out of `load_history_inner`'s live-client call.
pub(crate) fn truncate_at_turn_cap(
    mut turns: Vec<ThreadReadTurn>,
    turn_cap: Option<&str>,
    thread_id: &str,
) -> Vec<ThreadReadTurn> {
    let Some(cap_id) = turn_cap else {
        return turns;
    };
    match turns.iter().position(|t| t.id == cap_id) {
        Some(idx) => turns.truncate(idx + 1),
        None => {
            tracing::warn!(
                cap_id,
                thread_id,
                "fork turn cap id not found in the source thread; keeping all turns"
            );
        }
    }
    turns
}

pub(crate) struct LoadedHistory {
    pub messages: Vec<ChatMessage>,
    pub dependencies: Option<Vec<HistoryDependency>>,
    pub state: serde_json::Value,
}

pub(crate) struct HistoryState<'a> {
    pub images: HistoryImages<'a>,
    children: Children,
}

impl<'a> HistoryState<'a> {
    pub(crate) fn new(home: Option<&'a std::path::Path>) -> Self {
        Self {
            images: HistoryImages::new(home),
            children: Children::default(),
        }
    }
}

pub(crate) async fn load_history_inner(
    temp: &Arc<JsonRpcClient>,
    resume_thread_id: &str,
    executable: &str,
    home: Option<&std::path::Path>,
    turn_cap: Option<&str>,
    deps: Option<&CodexScanDeps>,
) -> Result<LoadedHistory, AdapterError> {
    let turns = crate::history_complete::read_complete(temp, resume_thread_id, executable).await?;
    let mut turns = truncate_at_turn_cap(turns, turn_cap, resume_thread_id);
    let mut state = HistoryState::new(home);
    let items = turns.iter_mut().rev().flat_map(|t| &mut t.items);
    state.images.load(items, resume_thread_id, temp).await;
    Ok(build_history(temp, resume_thread_id, executable, &turns, deps, &mut state).await)
}

// Reuse child reads and the image budget when a window expands across pages.
pub(crate) async fn build_history(
    temp: &Arc<JsonRpcClient>,
    thread_id: &str,
    executable: &str,
    turns: &[ThreadReadTurn],
    deps: Option<&CodexScanDeps>,
    state: &mut HistoryState<'_>,
) -> LoadedHistory {
    let HistoryState { children, images } = state;
    let spliced = crate::session::question_records_root(deps)
        .and_then(|root| crate::question_record::splice(turns, &root));
    let turns = spliced.as_deref().unwrap_or(turns);
    let mut all_items = turns.iter().flat_map(|t| &t.items);

    let child_thread_ids = collect_child_thread_ids(all_items.clone());

    let metadata = lookup_agent_metadata_with(&child_thread_ids, deps.map(|d| &d.registry));

    let rollout = deps.map(|d| &d.rollout);
    let structured_prompts = crate::history_collab_resolve::spawn_prompts(all_items.clone());
    let needs_briefs = all_items.any(|item| {
        matches!(
            item, ThreadItem::SubAgentActivity(activity) if activity.kind == "started"
                && !structured_prompts.contains_key(&activity.agent_thread_id)
        )
    });
    let missing: Vec<_> = child_thread_ids
        .into_iter()
        .filter(|id| !children.items.contains_key(id))
        .collect();
    let (loaded, dependencies) =
        load_children(temp, executable, &missing, &metadata, rollout, images).await;
    children.extend(loaded);
    load_spawn_briefs(children, needs_briefs, thread_id, deps).await;
    LoadedHistory {
        dependencies: if images.depends_on_files {
            None
        } else {
            dependencies
        },
        state: json!(metadata),
        messages: convert_turns(turns, thread_id, children, &metadata),
    }
}

async fn load_spawn_briefs(
    children: &mut Children,
    needed: bool,
    thread_id: &str,
    deps: Option<&CodexScanDeps>,
) {
    if !needed || children.rollout_briefs.is_some() {
        return;
    }
    let ids = [thread_id.to_owned()];
    let metadata = lookup_agent_metadata_with(&ids, deps.map(|d| &d.registry));
    let briefs = match metadata
        .get(thread_id)
        .and_then(|meta| meta.rollout_path.as_deref())
    {
        Some(path) => {
            crate::spawn_brief::rollout_spawn_briefs(path, thread_id, deps.map(|d| &d.rollout))
                .await
        }
        None => None,
    };
    children.rollout_briefs = Some(briefs.unwrap_or_default());
}

/// Child thread ids to fetch and nest, from both naming routes: a
/// `subAgentActivity` ping of any kind, and a `wait`'s `receiverThreadIds` (the
/// legacy route). Deduped and order-preserving.
fn collect_child_thread_ids<'a>(
    all_items: impl IntoIterator<Item = &'a ThreadItem>,
) -> Vec<String> {
    let mut child_thread_ids: Vec<String> = Vec::new();
    let mut push_unique = |id: &str| {
        if !child_thread_ids.iter().any(|existing| existing == id) {
            child_thread_ids.push(id.to_string());
        }
    };
    for item in all_items {
        match item {
            ThreadItem::SubAgentActivity(a) => push_unique(&a.agent_thread_id),
            ThreadItem::CollabAgentToolCall(c) if c.tool == "wait" => {
                for id in c.receiver_thread_ids.iter().flatten() {
                    push_unique(id);
                }
            }
            _ => {}
        }
    }
    child_thread_ids
}

#[cfg(test)]
#[path = "history_load_tests.rs"]
mod tests;
