//! Boot-time recovery: rebuild tracker entries for bash tasks whose spool
//! files outlived a daemon restart.

use std::collections::HashMap;
use std::fs::Metadata;
use std::path::Path;

use mainframe_types::background_task::{
    BackgroundTask, BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};
use mainframe_types::chat::{Chat, ChatStatus};

use crate::encoding::encode_cwd_segment;
use crate::lsof::lsof_task_writers;
use crate::spool_root::{is_task_output_under, spool_root};
use crate::spool_walker::{SpoolTaskEntry, walk_spool_tasks};
use crate::tracker::BackgroundTaskTracker;

#[path = "recovery_transcript.rs"]
mod recovery_transcript;
use recovery_transcript::{BashCall, read_tasks};

/// The database state reconcile reads.
pub struct ReconcileSnapshot {
    pub chats: Vec<Chat>,
    /// Project id → project path.
    pub project_paths: HashMap<String, String>,
}

/// Adopt every spooled task that belongs to a non-archived chat: running if a
/// process still writes its spool file, stopped otherwise.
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

    let mut tasks_by_session = HashMap::new();
    for entry in walk_spool_tasks(root, None).await {
        let Some(chat) = chat_by_session.get(&entry.sess) else {
            continue;
        };
        let Some((metadata, workspace)) =
            validated_output(chat, &project_paths, root, &entry).await
        else {
            continue;
        };
        let Ok(writers) = lsof_task_writers(&tracker.process, &entry.fp).await else {
            continue;
        };
        let mut writer = None;
        for pid in writers {
            if tracker.process.writer_in_workspace(pid, &workspace).await {
                writer = Some(pid);
                break;
            }
        }
        if !tasks_by_session.contains_key(&entry.sess) {
            let tasks = read_tasks(chat.session_file_path.as_deref(), &entry.sess).await;
            tasks_by_session.insert(entry.sess.clone(), tasks);
        }
        let call = tasks_by_session[&entry.sess].get(&entry.task_id);
        let task = recovered_task(&entry.task_id, &entry.fp, &metadata, writer.is_some(), call);
        if let Some(pid) = writer {
            tracker.set_pid(&chat.id, &entry.task_id, pid);
        }
        tracker.adopt(&chat.id, task);
    }
}

async fn validated_output(
    chat: &Chat,
    project_paths: &HashMap<String, String>,
    root: &Path,
    entry: &SpoolTaskEntry,
) -> Option<(Metadata, std::path::PathBuf)> {
    let effective_path = chat
        .worktree_path
        .as_ref()
        .or_else(|| project_paths.get(&chat.project_id))?;
    let workspace = tokio::fs::canonicalize(effective_path).await.ok()?;
    if encode_cwd_segment(&workspace.to_string_lossy()) != entry.cwd_seg
        || !is_task_output_under(root, Path::new(&entry.fp), &entry.task_id).await
    {
        return None;
    }
    let metadata = regular_file_metadata(&entry.fp).await?;
    Some((metadata, workspace))
}

/// Non-archived chats keyed by their vendor session id, the spool's `<sess>`
/// directory name.
fn chats_by_session(chats: Vec<Chat>) -> HashMap<String, Chat> {
    chats
        .into_iter()
        .filter(|chat| chat.adapter_id == "claude" && chat.status != ChatStatus::Archived)
        .filter_map(|chat| Some((chat.vendor_session_id.clone()?, chat)))
        .collect()
}

fn recovered_task(
    task_id: &str,
    fp: &str,
    metadata: &Metadata,
    running: bool,
    call: Option<&BashCall>,
) -> BackgroundTask {
    BackgroundTask {
        id: task_id.to_string(),
        // Only bash tasks spool to disk, so only they can be recovered.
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
        output_path: Some(fp.to_string()),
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
        workflow_name: None,
        run_id: None,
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
