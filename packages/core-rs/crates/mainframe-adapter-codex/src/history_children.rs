use crate::image_generation_history::HistoryImages;
use crate::jsonrpc::JsonRpcClient;
use crate::rollout_reader::{RolloutReaderDeps, resolve_rollout_path};
use crate::session::de;
use crate::thread_registry::AgentMetadata;
use crate::types::{ThreadItem, ThreadReadResult, ThreadReadTurn};
use mainframe_adapter_api::{AdapterError, HistoryDependency};
use serde_json::json;
use std::collections::HashMap;
use std::sync::Arc;

/// The child threads a history nests: each one's items, and its turns, from
/// `thread/read` or the rollout's turn events (#467).
#[derive(Clone, Default)]
pub(crate) struct Children {
    pub(crate) items: HashMap<String, Vec<ThreadItem>>,
    pub(crate) rollout_briefs: Option<HashMap<String, String>>,
    pub(crate) turns: HashMap<String, Vec<ThreadReadTurn>>,
}

impl Children {
    pub(crate) fn extend(&mut self, other: Children) {
        self.items.extend(other.items);
        self.turns.extend(other.turns);
    }
}

struct ChildHistory {
    items: Vec<ThreadItem>,
    turns: Option<Vec<ThreadReadTurn>>,
    source: Option<HistoryDependency>,
}

pub(super) async fn load_children(
    temp: &Arc<JsonRpcClient>,
    ids: &[String],
    metadata: &HashMap<String, AgentMetadata>,
    rollout: Option<&RolloutReaderDeps>,
    images: &mut HistoryImages<'_>,
) -> Result<(Children, Option<Vec<HistoryDependency>>), AdapterError> {
    let mut children = Children::default();
    let mut dependencies = Some(Vec::new());
    for id in ids {
        let Some(child) = read_child(temp, id, metadata.get(id), rollout, images).await? else {
            dependencies = None;
            continue;
        };
        match child.source {
            Some(source) => {
                if let Some(sources) = dependencies.as_mut() {
                    sources.push(source);
                }
            }
            None => dependencies = None,
        }
        if let Some(turns) = child.turns {
            children.turns.insert(id.clone(), turns);
        }
        children.items.insert(id.clone(), child.items);
    }
    Ok((children, dependencies))
}

async fn read_child(
    temp: &Arc<JsonRpcClient>,
    id: &str,
    metadata: Option<&AgentMetadata>,
    deps: Option<&RolloutReaderDeps>,
    images: &mut HistoryImages<'_>,
) -> Result<Option<ChildHistory>, AdapterError> {
    let rollout = metadata.and_then(|m| m.rollout_path.as_deref());
    if let Some(path) = rollout.filter(|path| !is_compressed(path))
        && let Some(history) = read_rollout(path, id, deps).await
    {
        return Ok(Some(history));
    }
    // The CLI reads the rollout for us here, including a zstd-compressed one
    // the text reader cannot. Stamping that file around the call keeps the
    // child cacheable: the parent's own history comes from `thread/read` and
    // is pinned to its rollout's stamp the same way.
    let before = match rollout {
        Some(path) if names_thread(path, id) => HistoryDependency::capture(path.into()).await,
        _ => None,
    };
    let value = match temp
        .request(
            "thread/read",
            Some(json!({ "threadId": id, "includeTurns": true })),
        )
        .await
    {
        Ok(value) => value,
        Err(error) => {
            tracing::warn!(error = %error.0, child_id = id, "failed to read child thread, nesting will be skipped");
            return Ok(None);
        }
    };
    let mut result: ThreadReadResult = de(value)?;
    let turns = result.thread.turns.take().unwrap_or_default();
    let mut items: Vec<_> = turns.iter().flat_map(|turn| turn.items.clone()).collect();
    images
        .load(items.iter_mut(), id, result.thread.fork_parent(id))
        .await;
    Ok(Some(ChildHistory {
        items,
        turns: Some(turns),
        source: still_current(before).await,
    }))
}

async fn read_rollout(
    path: &str,
    id: &str,
    deps: Option<&RolloutReaderDeps>,
) -> Option<ChildHistory> {
    let before = HistoryDependency::capture(path.into()).await;
    let resolved = resolve_rollout_path(path, Some(id), deps).await?;
    let raw = tokio::fs::read_to_string(resolved).await.ok()?;
    let (items, turns) = rollout::child_turns(&raw, id)?;
    if items.is_empty() {
        return None;
    }
    Some(ChildHistory {
        items,
        turns: Some(turns),
        source: still_current(before).await,
    })
}

async fn still_current(stamp: Option<HistoryDependency>) -> Option<HistoryDependency> {
    match stamp {
        Some(stamp) if stamp.is_current().await => Some(stamp),
        _ => None,
    }
}

/// Codex compresses a finished thread's rollout to `*.jsonl.zst`.
fn is_compressed(path: &str) -> bool {
    path.ends_with(".zst")
}

/// The rollout path comes from the CLI's database; like the text reader, only
/// trust one whose file name carries the thread's id.
fn names_thread(path: &str, id: &str) -> bool {
    std::path::Path::new(path)
        .file_name()
        .is_some_and(|name| name.to_string_lossy().contains(id))
}

#[path = "history_children_rollout.rs"]
mod rollout;

#[cfg(test)]
#[path = "history_children_tests.rs"]
mod tests;
