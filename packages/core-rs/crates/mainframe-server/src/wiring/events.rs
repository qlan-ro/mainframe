use mainframe_background_tasks::tracker::{BackgroundTaskTracker, TaskEvent};
use mainframe_chat::chat_manager::ChatManager;
use mainframe_types::events::DaemonEvent;
use std::sync::Arc;
use tokio::sync::broadcast;

/// Sends a chat's state again when its background work ends: lists and the
/// model picker read it from there, also for a chat that is not on screen.
pub(crate) fn spawn_work_ended_bridge(tracker: &BackgroundTaskTracker, chats: &Arc<ChatManager>) {
    let mut rx = tracker.subscribe();
    let chats = Arc::downgrade(chats);
    tokio::spawn(async move {
        loop {
            let chat_id = match rx.recv().await {
                Ok(TaskEvent::Ended { chat_id, .. } | TaskEvent::Abandoned { chat_id, .. }) => {
                    chat_id
                }
                Ok(_) => continue,
                Err(broadcast::error::RecvError::Lagged(n)) => {
                    tracing::warn!(dropped = n, "work-ended bridge lagged");
                    continue;
                }
                Err(broadcast::error::RecvError::Closed) => break,
            };
            let Some(chats) = chats.upgrade() else { break };
            chats.emit_chat_updated(&chat_id);
        }
    });
}

pub(crate) fn spawn_task_event_bridge(
    tracker: Arc<BackgroundTaskTracker>,
    bus: broadcast::Sender<DaemonEvent>,
) {
    let mut rx = tracker.subscribe();
    tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(TaskEvent::Started { chat_id, task }) => {
                    let _ = bus.send(DaemonEvent::BackgroundTaskStarted { chat_id, task });
                }
                Ok(TaskEvent::Updated { chat_id, task }) => {
                    let _ = bus.send(DaemonEvent::BackgroundTaskUpdated { chat_id, task });
                }
                Ok(TaskEvent::Ended { chat_id, task } | TaskEvent::Abandoned { chat_id, task }) => {
                    let _ = bus.send(DaemonEvent::BackgroundTaskEnded { chat_id, task });
                }
                Err(broadcast::error::RecvError::Lagged(n)) => {
                    tracing::warn!(dropped = n, "task-event bridge lagged");
                }
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    });
}

#[cfg(test)]
#[path = "events_tests.rs"]
mod tests;
