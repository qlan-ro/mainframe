//! Boot-time recovery: rebuild tracker entries for shell tasks whose
//! spool files outlived a daemon restart.

use std::collections::HashMap;
use std::fs::Metadata;
use std::path::Path;

use mainframe_types::background_task::{
    BackgroundTask, BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};
use mainframe_types::chat::{Chat, ChatStatus};
use mainframe_types::paths::encode_claude_project_path;

use crate::spool_root::{is_task_output_under, spool_root};
use crate::spool_walker::{SpoolTaskEntry, walk_spool_tasks};
use crate::tracker::BackgroundTaskTracker;

mod transcript;

pub use transcript::background_launch;
use transcript::{BashCall, read_tasks};

/// The database state reconcile reads.
pub struct ReconcileSnapshot {
    pub chats: Vec<Chat>,
    /// Project id → project path.
    pub project_paths: HashMap<String, String>,
}

/// Adopt every spooled shell task that belongs to a non-archived chat:
/// running if a process still writes its spool file, stopped otherwise. A
/// workflow's file holds only its final result, so it says nothing about
/// whether the workflow runs or how it ended.
pub async fn reconcile_background_tasks(
    tracker: &BackgroundTaskTracker,
    snapshot: ReconcileSnapshot,
) {
    reconcile_under(tracker, snapshot, &spool_root()).await;
}

async fn reconcile_under(
    tracker: &BackgroundTaskTracker,
    snapshot: ReconcileSnapshot,
    root: &Path,
) {
    let ReconcileSnapshot {
        chats,
        project_paths,
    } = snapshot;
    let chat_by_session = chats_by_session(chats);
    if chat_by_session.is_empty() {
        return;
    }

    let mut outputs = Vec::new();
    for entry in walk_spool_tasks(root, None).await {
        if !entry.is_workflow()
            && let Some(chat) = chat_by_session.get(&entry.sess)
            && let Some(metadata) = validated_output(chat, &project_paths, root, &entry).await
        {
            outputs.push((chat, entry, metadata));
        }
    }
    let files = outputs.iter().map(|(_, entry, _)| entry.fp.clone());
    let writers = match tracker.processes().writers(files.collect()).await {
        Ok(writers) => writers,
        Err(error) => {
            tracing::warn!(%error, "background task recovery could not probe spool files");
            return;
        }
    };

    let mut calls_by_session = HashMap::new();
    for (chat, entry, metadata) in outputs {
        let Some(pids) = writers.get(&entry.fp) else {
            continue;
        };
        if !calls_by_session.contains_key(&entry.sess) {
            let calls = read_tasks(chat.session_file_path.as_deref(), &entry.sess).await;
            calls_by_session.insert(entry.sess.clone(), calls);
        }
        let call = calls_by_session[&entry.sess].get(&entry.task_id);
        let task = recovered_task(entry, &metadata, !pids.is_empty(), call);
        tracker.adopt(&chat.id, task);
    }
}

async fn validated_output(
    chat: &Chat,
    project_paths: &HashMap<String, String>,
    root: &Path,
    entry: &SpoolTaskEntry,
) -> Option<Metadata> {
    let effective_path = chat
        .worktree_path
        .as_ref()
        .or_else(|| project_paths.get(&chat.project_id))?;
    let workspace = tokio::fs::canonicalize(effective_path).await.ok()?;
    if encode_claude_project_path(&workspace.to_string_lossy()) != entry.cwd_seg
        || !is_task_output_under(root, Path::new(&entry.fp), &entry.task_id).await
    {
        return None;
    }
    regular_file_metadata(&entry.fp).await
}

/// Non-archived chats keyed by their vendor session id, the spool's `<sess>`
/// directory name.
fn chats_by_session(chats: Vec<Chat>) -> HashMap<String, Chat> {
    chats
        .into_iter()
        .filter(|chat| chat.status != ChatStatus::Archived)
        .filter_map(|chat| Some((chat.vendor_session_id.clone()?, chat)))
        .collect()
}

fn recovered_task(
    entry: SpoolTaskEntry,
    metadata: &Metadata,
    running: bool,
    call: Option<&BashCall>,
) -> BackgroundTask {
    BackgroundTask {
        id: entry.task_id,
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: call.map(|call| call.id.clone()).unwrap_or_default(),
        command: call.map_or_else(
            || "Background command (from before restart)".to_string(),
            |call| call.command.clone(),
        ),
        description: call
            .map(|call| call.description.clone())
            .unwrap_or_default(),
        output_path: Some(entry.fp),
        started_at: time_ms(metadata.created()).unwrap_or_else(|| mtime_ms(metadata)),
        ended_at: (!running).then(|| mtime_ms(metadata)),
        status: if running {
            BackgroundTaskStatus::Running
        } else {
            BackgroundTaskStatus::Stopped
        },
        last_output_line: None,
        summary: (!running).then(|| "recovered after daemon restart".to_string()),
        usage: None,
        recovered: Some(true),
        foreground: false,
        workflow_name: None,
        run_id: None,
        port: None,
    }
}

/// Metadata of `path` when it is a regular file and not a symlink.
async fn regular_file_metadata(path: &str) -> Option<Metadata> {
    let metadata = tokio::fs::symlink_metadata(path).await.ok()?;
    metadata.is_file().then_some(metadata)
}

fn time_ms(time: std::io::Result<std::time::SystemTime>) -> Option<i64> {
    let elapsed = time.ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    i64::try_from(elapsed.as_millis()).ok()
}

fn mtime_ms(metadata: &Metadata) -> i64 {
    time_ms(metadata.modified()).unwrap_or_default()
}

#[cfg(test)]
#[path = "reconcile_tests.rs"]
mod tests;
