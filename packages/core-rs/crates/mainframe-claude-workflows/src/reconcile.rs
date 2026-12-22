//! Terminal reconciliation: once a run goes terminal in memory, spawn a task
//! that reads the on-disk record and, if found, supersedes the retained
//! snapshot if the chat still exists. When no record is found, unreadable or
//! never written, the stamped terminal status and retained snapshot are left
//! alone; the daemon never invents an outcome the record did not supply.

use std::future::Future;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use mainframe_types::claude_workflow::ClaudeWorkflowRun;

use crate::record::read_run_record;
use crate::store::ClaudeWorkflowStore;

/// The CLI writes the record a few milliseconds after it reports the end.
const RETRY_DELAYS: [Duration; 3] = [
    Duration::from_millis(100),
    Duration::from_millis(500),
    Duration::from_secs(2),
];

/// Where a chat's Claude session writes its workflow records.
#[derive(Debug, Clone)]
pub struct RecordLocation {
    pub project_dir: PathBuf,
    pub session_id: String,
}

/// Reads the task's record in the background and applies it to the store
/// once the CLI has written it.
pub fn spawn_terminal_reconcile(
    store: Arc<ClaudeWorkflowStore>,
    chat_id: String,
    task_id: String,
    loc: RecordLocation,
) {
    let (generation, run_id) = store.begin_reconcile(&chat_id, &task_id);
    tokio::spawn(async move {
        let read = || {
            read_run_record(
                &loc.project_dir,
                &loc.session_id,
                &task_id,
                run_id.as_deref(),
            )
        };
        let Some(record) = with_retries(read).await else {
            tracing::debug!(
                chat_id = %chat_id,
                task_id = %task_id,
                session_id = %loc.session_id,
                "no workflow run record found for terminal task"
            );
            return;
        };
        store.finish_reconcile(&chat_id, &generation, record);
    });
}

async fn with_retries<F, Fut>(mut read: F) -> Option<ClaudeWorkflowRun>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Option<ClaudeWorkflowRun>>,
{
    if let Some(record) = read().await {
        return Some(record);
    }
    for delay in RETRY_DELAYS {
        tokio::time::sleep(delay).await;
        if let Some(record) = read().await {
            return Some(record);
        }
    }
    None
}

#[cfg(test)]
#[path = "reconcile_tests.rs"]
mod tests;
