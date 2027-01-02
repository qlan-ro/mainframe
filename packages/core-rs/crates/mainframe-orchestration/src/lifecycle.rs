//! The service's reactions to chat lifecycle: task progress, outbox flushes,
//! and credential revocation on exit.

use std::sync::Arc;

use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use mainframe_types::orchestration::{AgentOutboxEntry, OutboxDelivery, TaskDelivery};
use tokio::sync::broadcast::error::RecvError;

use crate::errors::{ErrorCode, ToolError};
use crate::outcome::{whole_answer, with_answer};
use crate::service::OrchestrationService;
use crate::waiter::event_chat_id;

impl OrchestrationService {
    /// What Mainframe is holding for `chat_id`, oldest first, as the
    /// target's `Chat.agent_outbox` shows it.
    #[must_use]
    pub fn agent_outbox(&self, chat_id: &str) -> Vec<AgentOutboxEntry> {
        let held = self.is_held(chat_id);
        self.outbox
            .list_for(chat_id)
            .into_iter()
            .map(|e| AgentOutboxEntry {
                system_originated: matches!(e.kind, crate::outbox::OutboxKind::TaskResult { .. }),
                delivery: (e.steer.as_ref().is_some_and(|attempt| !attempt.awaiting)
                    || (held && matches!(e.kind, crate::outbox::OutboxKind::TaskResult { .. })))
                .then_some(OutboxDelivery::Stalled),
                entry_id: e.entry_id,
                from_chat_id: e.from_chat_id,
                preview: e.preview,
            })
            .collect()
    }

    /// The user's cancel on one held message; a cancelled task result is
    /// recorded as dropped. False when the entry is gone (already sent).
    pub async fn cancel_outbox_entry(&self, chat_id: &str, entry_id: &str) -> bool {
        let Some(entry) = self.outbox.cancel(chat_id, entry_id) else {
            return false;
        };
        self.set_delivery(&[entry], TaskDelivery::Dropped).await;
        true
    }

    /// Reacts to one daemon event. Public so the server can drive it from
    /// its own broadcast pump in tests.
    pub async fn on_event(&self, event: &DaemonEvent) {
        match event {
            DaemonEvent::ProcessStopped { process_id } if !process_id.is_empty() => {
                self.revoke_session(process_id);
            }
            // Offload already revoked before broadcast. A resumed chat may have a new session.
            DaemonEvent::ChatEnded { chat_id } => {
                self.revoke(chat_id);
                if let Some(computer) = self.computer() {
                    computer.forget(chat_id);
                }
            }
            // A turn cancelled in the provider itself, without our Stop.
            DaemonEvent::ChatUpdated {
                chat,
                reason: Some(ChatUpdatedReason::Interrupted),
            } => {
                if let Some(computer) = self.computer() {
                    computer.interrupted(&chat.id);
                }
            }
            // Our own announcements; reacting would only re-read the same task.
            DaemonEvent::DelegatedTaskUpdated { .. } => return,
            _ => {}
        }
        let Some(chat_id) = event_chat_id(event) else {
            return;
        };
        if let Some(task_id) = self.tracked_task(chat_id) {
            if let DaemonEvent::ChatUpdated { chat, reason } = event
                && *reason == Some(ChatUpdatedReason::Completed)
                && let Some(shown) = &chat.last_answer
                && let Err(err) = self.keep_answer(&task_id, shown).await
            {
                tracing::warn!(task_id, error = %err, "failed to keep a session's answer");
            }
            let reason = match event {
                DaemonEvent::ChatUpdated { reason, .. } => *reason,
                _ => None,
            };
            self.advance_or_warn(&task_id, reason).await;
        }
        // After advancing, which reads the stopping flag.
        self.settle_turn(chat_id).await;
        self.try_flush(chat_id).await;
    }

    /// A turn can end with the real answer while helpers still run, and a later one only add a note.
    async fn keep_answer(&self, task_id: &str, shown: &str) -> Result<(), ToolError> {
        let _guard = self.task_lock.lock().await;
        let mut task = self.find_task(task_id).await?;
        if task.status.is_terminal() {
            return Ok(());
        }
        let messages = self.port.messages(&task.child_chat_id).await;
        task.summary = with_answer(task.summary, whole_answer(&messages, shown));
        self.tasks.update(task).await?;
        Ok(())
    }

    async fn on_lagged(&self) {
        self.reconcile_tracked_tasks().await;
        for chat_id in self.unsettled() {
            self.settle_turn(&chat_id).await;
        }
        for target in self.outbox.targets() {
            self.try_flush(&target).await;
        }
    }

    async fn reconcile_tracked_tasks(&self) {
        for task_id in self.tracked_tasks() {
            self.advance_or_warn(&task_id, None).await;
        }
    }

    async fn advance_or_warn(&self, task_id: &str, reason: Option<ChatUpdatedReason>) {
        match self.advance(task_id, reason).await {
            Ok(_) => {}
            // Deleting a chat deletes its task rows, so there is nothing left to advance.
            Err(err) if err.code == ErrorCode::TaskNotFound => {
                for parent in self.untrack_task(task_id) {
                    self.port.chat_changed(&parent);
                }
            }
            Err(err) => tracing::warn!(task_id, error = %err, "failed to advance a delegated task"),
        }
    }

    /// Drives [`Self::on_event`] from the daemon broadcast until it closes.
    pub fn spawn_event_loop(self: &Arc<Self>) -> tokio::task::JoinHandle<()> {
        let svc = Arc::clone(self);
        let mut rx = svc.port.subscribe();
        tokio::spawn(async move {
            let period = std::time::Duration::from_secs(5);
            let mut tick = tokio::time::interval_at(tokio::time::Instant::now() + period, period);
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                let pending = svc.has_tracked_tasks() || !svc.steer_backoff.is_empty();
                let event = tokio::select! {
                    _ = tick.tick(), if pending => {
                        svc.reconcile_tracked_tasks().await;
                        svc.retry_stalled_steers().await;
                        continue;
                    }
                    event = rx.recv() => event,
                };
                match event {
                    Ok(event) => svc.on_event(&event).await,
                    Err(RecvError::Lagged(skipped)) => {
                        tracing::warn!(skipped, "orchestration event loop lagged");
                        svc.on_lagged().await;
                    }
                    Err(RecvError::Closed) => break,
                }
            }
        })
    }
}

#[cfg(test)]
#[path = "lifecycle_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "lifecycle_reconcile_tests.rs"]
mod reconcile_tests;
