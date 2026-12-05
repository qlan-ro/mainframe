//! `load_history_inner` — the loadHistory temp-app-server + thread/read
//! recursion, kept apart from `session.rs` to keep that file smaller.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_adapter_api::AdapterError;
use mainframe_types::chat::ChatMessage;
use serde_json::json;

use crate::jsonrpc::JsonRpcClient;
use crate::presentation_history::convert_turns;
#[path = "history_children.rs"]
mod children;
use crate::session::CodexScanDeps;
use crate::session::de;
use crate::thread_registry::{AgentMetadata, lookup_agent_metadata_with};
use crate::types::{ThreadItem, ThreadReadResult, ThreadReadTurn};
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

pub(crate) async fn load_history_inner(
    temp: &Arc<JsonRpcClient>,
    resume_thread_id: &str,
    project_path: &str,
    turn_cap: Option<&str>,
    deps: Option<&CodexScanDeps>,
) -> Result<LoadedHistory, AdapterError> {
    let _ = project_path;
    let read: ThreadReadResult = de(temp
        .request(
            "thread/read",
            Some(json!({ "threadId": resume_thread_id, "includeTurns": true })),
        )
        .await
        .map_err(AdapterError::from)?)?;

    let turns = truncate_at_turn_cap(
        read.thread.turns.unwrap_or_default(),
        turn_cap,
        resume_thread_id,
    );

    build_history(temp, resume_thread_id, &turns, None, deps).await
}

/// Nest the child threads the `turns` name and convert them to messages.
/// Shared by the whole-thread read and each page of a paged read.
pub(crate) async fn build_history(
    temp: &Arc<JsonRpcClient>,
    thread_id: &str,
    turns: &[ThreadReadTurn],
    // Children already read by an earlier call over the same thread; a window
    // that converts again after each page passes one so no child is re-read.
    known_children: Option<&mut Children>,
    // Where the sub-agent registry and child rollouts are read from; `None`
    // is the real `~/.codex` (tests inject temp ones through
    // `CodexSession::set_scan_deps`).
    deps: Option<&CodexScanDeps>,
) -> Result<LoadedHistory, AdapterError> {
    let spliced = crate::session::question_records_root(deps)
        .and_then(|root| crate::question_record::splice(turns, &root));
    let turns = spliced.as_deref().unwrap_or(turns);
    let all_items: Vec<ThreadItem> = turns.iter().flat_map(|t| t.items.iter().cloned()).collect();

    let child_thread_ids = collect_child_thread_ids(&all_items);

    let agent_meta_by_thread: HashMap<String, AgentMetadata> = if child_thread_ids.is_empty() {
        HashMap::new()
    } else {
        lookup_agent_metadata_with(&child_thread_ids, deps.map(|d| &d.registry))
    };

    let rollout = deps.map(|d| &d.rollout);
    let structured_prompts = crate::history_collab_resolve::spawn_prompts(&all_items);
    let needs_briefs = all_items.iter().any(|item| {
        matches!(
            item, ThreadItem::SubAgentActivity(activity) if activity.kind == "started"
                && !structured_prompts.contains_key(&activity.agent_thread_id)
        )
    });
    let (children, dependencies) = match known_children {
        None => {
            let (mut children, dependencies) =
                load_children(temp, &child_thread_ids, &agent_meta_by_thread, rollout).await?;
            load_spawn_briefs(&mut children, needs_briefs, thread_id, deps).await;
            (children, dependencies)
        }
        Some(known) => {
            let missing: Vec<String> = child_thread_ids
                .iter()
                .filter(|id| !known.items.contains_key(*id))
                .cloned()
                .collect();
            let (loaded, dependencies) =
                load_children(temp, &missing, &agent_meta_by_thread, rollout).await?;
            known.extend(loaded);
            load_spawn_briefs(known, needs_briefs, thread_id, deps).await;
            (known.clone(), dependencies)
        }
    };
    Ok(LoadedHistory {
        dependencies,
        state: json!(agent_meta_by_thread),
        messages: convert_turns(turns, thread_id, &children, &agent_meta_by_thread),
    })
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
fn collect_child_thread_ids(all_items: &[ThreadItem]) -> Vec<String> {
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
