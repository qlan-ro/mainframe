//! Delegated-task state: advancing a task from its child chat's state,
//! finalizing it once, and owing the parent exactly one delivery.
//!
//! A successful task waits for its child and any nested work to settle.
//! Once terminal, later messages to the child never reopen it.

use mainframe_types::events::ChatUpdatedReason;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskStatus};
use mainframe_types::sync::LockExt as _;

use crate::errors::{ErrorCode, PortError, ToolError};
use crate::outcome::{Outcome, failed_outcome, idle_outcome, interrupted_outcome, not_started};
use crate::ports::ChatView;
use crate::service::OrchestrationService;
use crate::state::ChatState;

/// The daemon's timestamp shape (`2026-10-06T12:00:00.000Z`).
pub(crate) fn now() -> String {
    mainframe_types::time::now_iso8601()
}

/// Proof that the caller holds [`OrchestrationService::task_lock`].
pub(crate) type TaskGuard<'a> = tokio::sync::MutexGuard<'a, ()>;

impl OrchestrationService {
    fn track_child(&self, task: &DelegatedTask) {
        self.active_children
            .lock_recover()
            .insert(task.child_chat_id.clone(), task.id.clone());
    }

    fn untrack_child(&self, child_chat_id: &str) {
        self.active_children.lock_recover().remove(child_chat_id);
    }

    pub(crate) fn untrack_task(&self, task_id: &str) {
        self.active_children
            .lock_recover()
            .retain(|_, tracked| tracked != task_id);
    }

    pub(crate) fn tracked_task(&self, child_chat_id: &str) -> Option<String> {
        self.active_children
            .lock_recover()
            .get(child_chat_id)
            .cloned()
    }

    pub(crate) fn has_tracked_tasks(&self) -> bool {
        !self.active_children.lock_recover().is_empty()
    }

    pub(crate) fn tracked_tasks(&self) -> Vec<String> {
        self.active_children
            .lock_recover()
            .values()
            .cloned()
            .collect()
    }

    pub(crate) async fn find_task(&self, task_id: &str) -> Result<DelegatedTask, ToolError> {
        let task = self.tasks.get(task_id).await?;
        task.ok_or_else(|| task_not_found(task_id))
    }

    pub(crate) async fn awaits_subtask_results(&self, chat_id: &str) -> Result<bool, ToolError> {
        let tasks = self.tasks.by_parent(chat_id, u32::MAX).await?;
        Ok(tasks.iter().any(|task| {
            !task.status.is_terminal()
                || matches!(task.delivery, TaskDelivery::Owed | TaskDelivery::Queued)
        }))
    }

    /// Moves a recorded task to running (or failed) once its prompt was sent,
    /// unless it was cancelled meanwhile: a cancelled task stays cancelled, and
    /// the turn the prompt just started is stopped.
    pub(crate) async fn settle_start(
        &self,
        task: &DelegatedTask,
        sent: Result<(), PortError>,
    ) -> Result<DelegatedTask, ToolError> {
        let (task, cancelled) = {
            let guard = self.task_lock.lock().await;
            // Tracked whatever fails below: the row is open and the child runs,
            // so the child's next event gets to try again.
            self.track_child(task);
            let mut task = self.find_task(&task.id).await?;
            let cancelled = task.status.is_terminal();
            match &sent {
                _ if cancelled => self.untrack_child(&task.child_chat_id),
                Err(err) => {
                    tracing::warn!(
                        chat_id = task.child_chat_id,
                        task_id = task.id,
                        error = %err,
                        "delegated task prompt failed"
                    );
                    task = self.finalize(&guard, task, not_started(err)).await?;
                }
                Ok(()) => {
                    task.status = TaskStatus::Running;
                    task.updated_at = now();
                    self.save(&task).await?;
                }
            }
            (task, cancelled)
        };
        if !cancelled {
            // Catches a child that finished before it was tracked.
            return self.advance(&task.id, None).await;
        }
        if sent.is_ok() {
            self.begin_stop(&task.child_chat_id).await;
            let _ = /* expected */ self.port.interrupt(&task.child_chat_id).await;
        }
        Ok(task)
    }

    /// Ends the task running in `child_chat_id`, if any, because the results it
    /// waits for could not be delivered: it would otherwise stay open, held,
    /// with nothing left to wake it. Returns the parent it now owes.
    pub(crate) async fn fail_undeliverable(
        &self,
        child_chat_id: &str,
    ) -> Result<Option<String>, ToolError> {
        let Some(task_id) = self.tracked_task(child_chat_id) else {
            return Ok(None);
        };
        let guard = self.task_lock.lock().await;
        let task = self.find_task(&task_id).await?;
        if task.status.is_terminal() {
            return Ok(None);
        }
        let failed = Outcome::without_summary(
            TaskStatus::Failed,
            "A message the task was waiting for could not be delivered to its chat.",
        );
        let task = self.finalize(&guard, task, failed).await?;
        Ok(Some(task.parent_chat_id))
    }

    /// Re-reads the child and moves the task forward.
    pub(crate) async fn advance(
        &self,
        task_id: &str,
        reason: Option<ChatUpdatedReason>,
    ) -> Result<DelegatedTask, ToolError> {
        let task = {
            let guard = self.task_lock.lock().await;
            self.advance_locked(&guard, task_id, reason).await?
        };
        // Outside the lock: a delivery may have to start the parent's CLI.
        if task.delivery == TaskDelivery::Owed {
            self.try_flush(&task.parent_chat_id).await;
        }
        Ok(task)
    }

    pub(crate) async fn advance_for_read(
        &self,
        ctx: &crate::calls::CallCtx,
        task_id: &str,
    ) -> Result<DelegatedTask, ToolError> {
        let task = {
            let _flush = self.flush_lock.lock().await;
            let guard = self.task_lock.lock().await;
            let task = self.advance_locked(&guard, task_id, None).await?;
            self.acknowledge_locked(ctx, task).await?
        };
        let task = self.withdraw_read_result(ctx, task).await;
        if task.delivery == TaskDelivery::Owed {
            self.try_flush(&task.parent_chat_id).await;
        }
        Ok(task)
    }

    async fn advance_locked(
        &self,
        guard: &TaskGuard<'_>,
        task_id: &str,
        reason: Option<ChatUpdatedReason>,
    ) -> Result<DelegatedTask, ToolError> {
        let task = self.find_task(task_id).await?;
        if task.status.is_terminal() || self.tracked_task(&task.child_chat_id).is_none() {
            return Ok(task);
        }
        let Some(child) = self.port.chat(&task.child_chat_id).await? else {
            let gone = Outcome::without_summary(TaskStatus::Failed, "The task's chat was deleted.");
            return self.finalize(guard, task, gone).await;
        };
        let task = self.record_effort(task, &child).await?;
        let state = self.state_of(&child);
        let next = match state {
            ChatState::Ended | ChatState::Archived => {
                let closed = Outcome::without_summary(
                    TaskStatus::Interrupted,
                    "The task's chat was closed.",
                );
                return self.finalize(guard, task, closed).await;
            }
            _ if reason == Some(ChatUpdatedReason::Interrupted)
                || (state == ChatState::Idle && self.is_stopping(&child.id)) =>
            {
                let messages = self.port.messages(&child.id).await;
                return self
                    .finalize(guard, task, interrupted_outcome(&messages))
                    .await;
            }
            _ if reason == Some(ChatUpdatedReason::Error) => {
                let messages = self.port.messages(&child.id).await;
                return self.finalize(guard, task, failed_outcome(&messages)).await;
            }
            ChatState::WaitingForPermission => TaskStatus::Waiting,
            ChatState::Idle if child.awaits_key => TaskStatus::Waiting,
            ChatState::Working => TaskStatus::Running,
            ChatState::Idle => {
                if let Some(outcome) = self.idle_task_outcome(&child).await? {
                    return self.finalize(guard, task, outcome).await;
                }
                TaskStatus::Running
            }
        };
        self.update_status(task, next).await
    }

    async fn idle_task_outcome(&self, child: &ChatView) -> Result<Option<Outcome>, ToolError> {
        let mut waiting = child.background_work || self.awaits_subtask_results(&child.id).await?;
        if !waiting {
            // The queue can start a turn before it marks a subtask result delivered.
            let fresh = self.port.chat(&child.id).await?;
            let Some(idle) = fresh.filter(|chat| self.state_of(chat) == ChatState::Idle) else {
                return Ok(None);
            };
            waiting = idle.background_work || idle.awaits_key;
        }
        let outcome = idle_outcome(&self.port.messages(&child.id).await);
        Ok((!waiting || outcome.status == TaskStatus::Failed).then_some(outcome))
    }

    async fn update_status(
        &self,
        mut task: DelegatedTask,
        next: TaskStatus,
    ) -> Result<DelegatedTask, ToolError> {
        if next != task.status {
            task.status = next;
            task.updated_at = now();
            self.save(&task).await?;
        }
        Ok(task)
    }

    /// Makes `task` terminal and queues the delivery it owes the parent (none
    /// for a cancellation the parent asked for itself). The caller
    /// flushes the parent once it has released the lock.
    pub(crate) async fn finalize(
        &self,
        _guard: &TaskGuard<'_>,
        mut task: DelegatedTask,
        outcome: Outcome,
    ) -> Result<DelegatedTask, ToolError> {
        let at = now();
        task.status = outcome.status;
        task.summary = outcome.summary;
        task.error = outcome.error;
        task.updated_at = at.clone();
        task.completed_at = Some(at);
        let told = task.cancel_reason.as_deref() == Some(STOPPED_BY_PERSON);
        task.delivery = if task.status == TaskStatus::Cancelled && !told {
            TaskDelivery::Dropped
        } else {
            TaskDelivery::Owed
        };
        // Saved before it is untracked: an unsaved ending leaves the row open,
        // so the child's next event has to try again.
        self.save(&task).await?;
        self.untrack_child(&task.child_chat_id);
        if task.delivery == TaskDelivery::Owed {
            self.queue_delivery(&task);
        }
        tracing::info!(
            chat_id = task.child_chat_id,
            task_id = task.id,
            status = task.status.as_str(),
            "delegated task finished"
        );
        Ok(task)
    }
}

/// Why a task ended when the person stopped just that one. Its parent is told.
pub(crate) const STOPPED_BY_PERSON: &str =
    "The user stopped this task. Go on without it and don't start it again.";

pub(crate) fn task_not_found(task_id: &str) -> ToolError {
    ToolError::new(ErrorCode::TaskNotFound, format!("No task {task_id}."))
}

#[cfg(test)]
#[path = "tasks_tests.rs"]
mod tests;
