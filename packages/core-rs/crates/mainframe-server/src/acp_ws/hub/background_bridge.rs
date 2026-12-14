//! Follows the tracker for the daemon's life: each event of a task running
//! apart from the turn becomes a fact for the chat's reporting connections,
//! and each such shell's spool file is read on a short tick, its output
//! always ahead of its end. A task its launching call waits on is part of
//! the turn, and becomes background work only once it moves there. An agent
//! the turn waits on is followed too, so its child can offer a stop.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use mainframe_acp::children::WorkFact;
use mainframe_background_tasks::spool_root::is_spool_task_output;
use mainframe_background_tasks::tracker::{BackgroundTaskTracker, TaskEvent};
use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus, BackgroundWorkKind};
use tokio::io::{AsyncReadExt as _, AsyncSeekExt as _};
use tokio::sync::broadcast::error::RecvError;
use tokio::time::MissedTickBehavior;

use super::FacadeHub;
use super::background::KEPT_OUTPUT_BYTES;

const OUTPUT_POLL: Duration = Duration::from_millis(500);

/// Subscribe now, so no event after boot is missed, and follow from a task.
pub fn spawn_background_bridge(hub: &Arc<FacadeHub>, tracker: &BackgroundTaskTracker) {
    let mut events = tracker.subscribe();
    let hub = Arc::clone(hub);
    tokio::spawn(async move {
        let mut poll = tokio::time::interval(OUTPUT_POLL);
        poll.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                event = events.recv() => match event {
                    Ok(event) => hub.on_task_event(event).await,
                    Err(RecvError::Lagged(dropped)) => {
                        tracing::warn!(dropped, "background work bridge lagged");
                    }
                    Err(RecvError::Closed) => break,
                },
                _ = poll.tick() => hub.read_outputs().await,
            }
        }
    });
}

impl FacadeHub {
    pub(crate) async fn on_task_event(&self, event: TaskEvent) {
        match event {
            TaskEvent::Started { chat_id, task } | TaskEvent::Updated { chat_id, task } => {
                if task.status != BackgroundTaskStatus::Running || !followed(&task) {
                    return;
                }
                let path = spool_output(&task).await;
                self.background.track(&chat_id, task.clone(), path);
                self.send_work(&chat_id, WorkFact::Running(task));
            }
            TaskEvent::Ended { chat_id, task } => self.task_gone(&chat_id, task, false).await,
            TaskEvent::Abandoned { chat_id, task } => self.task_gone(&chat_id, task, true).await,
        }
    }

    /// The output a task wrote goes out before its end.
    async fn task_gone(&self, chat_id: &str, task: BackgroundTask, lost: bool) {
        if let Some((path, end)) = self.background.output_of(chat_id, &task.id) {
            self.read_output(chat_id, &task.id, &path, end).await;
        }
        if !self.background.untrack(chat_id, &task.id, lost) {
            return;
        }
        let fact = if lost {
            WorkFact::Lost(task)
        } else {
            WorkFact::Ended(task)
        };
        self.send_work(chat_id, fact);
    }

    pub(crate) async fn read_outputs(&self) {
        for (chat_id, task_id, path, end) in self.background.shells() {
            self.read_output(&chat_id, &task_id, &path, end).await;
        }
    }

    async fn read_output(&self, chat_id: &str, task_id: &str, path: &Path, end: u64) {
        let Some((offset, data)) = read_new(path, end).await else {
            return;
        };
        self.background.keep(chat_id, task_id, offset, &data);
        let task_id = task_id.to_string();
        self.send_work(
            chat_id,
            WorkFact::Output {
                task_id,
                offset,
                data,
            },
        );
    }
}

fn followed(task: &BackgroundTask) -> bool {
    !task.foreground || task.kind == BackgroundWorkKind::Agent
}

/// A shell's spool file, once it is shown to be one.
async fn spool_output(task: &BackgroundTask) -> Option<PathBuf> {
    if task.kind != BackgroundWorkKind::Bash {
        return None;
    }
    let path = PathBuf::from(task.output_path.as_deref()?);
    is_spool_task_output(&path, &task.id).await.then_some(path)
}

/// What the file gained past `end`: its newest `KEPT_OUTPUT_BYTES` at most,
/// and where they start. A file that cannot be read yet gains nothing.
async fn read_new(path: &Path, end: u64) -> Option<(u64, Vec<u8>)> {
    let mut file = tokio::fs::File::open(path).await.ok()?;
    let size = file.metadata().await.ok()?.len();
    if size <= end {
        return None;
    }
    let offset = end.max(size.saturating_sub(KEPT_OUTPUT_BYTES));
    file.seek(std::io::SeekFrom::Start(offset)).await.ok()?;
    let mut data = Vec::with_capacity((size - offset) as usize);
    file.take(size - offset).read_to_end(&mut data).await.ok()?;
    Some((offset, data))
}
