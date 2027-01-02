//! Delegated-task state: advancing a task from its child chat's state,
//! finalizing it once, and owing the parent exactly one delivery.
//!
//! A successful task waits for its child and any nested work to settle.
//! Once terminal, later messages to the child never reopen it.

use mainframe_types::chat::ChatStatus;
use mainframe_types::events::ChatUpdatedReason;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskStatus};

use crate::errors::{ErrorCode, PortError, ToolError};
use crate::outcome::{
    Outcome, failed_outcome, idle_outcome, interrupted_outcome, not_started, noun, with_answer,
};
use crate::ports::ChatView;
use crate::reports::is_report;
use crate::service::OrchestrationService;
use crate::state::ChatState;
use crate::tasks_ops::STOPPED_BY_PERSON;

/// The daemon's timestamp shape (`2026-10-06T12:00:00.000Z`).
pub(crate) fn now() -> String {
    mainframe_types::time::now_iso8601()
}

/// Proof that the caller holds [`OrchestrationService::task_lock`].
pub(crate) type TaskGuard<'a> = tokio::sync::MutexGuard<'a, ()>;

impl OrchestrationService {
    pub(crate) async fn find_task(&self, task_id: &str) -> Result<DelegatedTask, ToolError> {
        let task = self.tasks.get(task_id).await?;
        task.ok_or_else(|| task_not_found(task_id))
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
            &format!(
                "A message the {} was waiting for could not be delivered to its chat.",
                noun(&task)
            ),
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
        if task.delivery == TaskDelivery::Owed || task.status == TaskStatus::Waiting {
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
        let child = match self.port.chat(&task.child_chat_id).await? {
            Some(child) if !is_report(&task) || child.status != ChatStatus::Archived => child,
            _ => {
                let gone = self.gone_outcome(&task);
                return self.finalize(guard, task, gone).await;
            }
        };
        let task = self.record_effort(task, &child).await?;
        let state = self.state_of(&child);
        if let Some(outcome) = self.ending(&task, &child, state, reason).await? {
            if is_report(&task) && self.is_closing_or_closed(&child.id).await? {
                return Ok(task);
            }
            return self.finalize(guard, task, outcome).await;
        }
        let task = match reason {
            Some(ChatUpdatedReason::Completed) => self.keep_answer(task).await?,
            _ => task,
        };
        let next = match state {
            ChatState::WaitingForPermission => TaskStatus::Waiting,
            ChatState::Idle if child.awaits_key => TaskStatus::Waiting,
            _ => TaskStatus::Running,
        };
        self.update_status(task, next, &child).await
    }

    /// A turn can end with the real answer while helpers still run, and a later one only add a note.
    async fn keep_answer(&self, mut task: DelegatedTask) -> Result<DelegatedTask, ToolError> {
        let answer = idle_outcome(&self.port.messages(&task.child_chat_id).await).summary;
        task.summary = with_answer(task.summary, answer);
        self.tasks.update(task.clone()).await?;
        Ok(task)
    }

    /// How `task` ended, or `None` while its child still has work to do.
    async fn ending(
        &self,
        task: &DelegatedTask,
        child: &ChatView,
        state: ChatState,
        reason: Option<ChatUpdatedReason>,
    ) -> Result<Option<Outcome>, ToolError> {
        let noun = noun(task);
        let interrupted =
            reason == Some(ChatUpdatedReason::Interrupted) && !self.outlives_interrupt(task, child);
        let stopped = child.cut_short || self.is_stopping(&child.id);
        Ok(match state {
            ChatState::Ended | ChatState::Archived => Some(Outcome::without_summary(
                TaskStatus::Interrupted,
                &format!("The {noun}'s chat was closed."),
            )),
            _ if interrupted || (state == ChatState::Idle && stopped) => {
                let messages = self.port.messages(&child.id).await;
                Some(interrupted_outcome(&messages, noun))
            }
            _ if reason == Some(ChatUpdatedReason::Error) => {
                let messages = self.port.messages(&child.id).await;
                Some(failed_outcome(&messages, noun))
            }
            ChatState::Idle if !child.awaits_key => self.idle_task_outcome(child).await?,
            _ => None,
        })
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
        child: &ChatView,
    ) -> Result<DelegatedTask, ToolError> {
        if next != task.status {
            task.status = next;
            task.updated_at = now();
            self.save(&task).await?;
        }
        self.note_waiting(&task, child);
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
        task.summary = with_answer(task.summary, outcome.summary);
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
        self.forget_waiting(&task);
        if task.delivery == TaskDelivery::Owed {
            // A Stop held what was there then, not what finishes later.
            if is_report(&task) && !self.is_stopping(&task.parent_chat_id) {
                self.release(&task.parent_chat_id);
            }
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

pub(crate) fn task_not_found(task_id: &str) -> ToolError {
    ToolError::new(ErrorCode::TaskNotFound, format!("No task {task_id}."))
}

#[cfg(test)]
#[path = "tasks_tests.rs"]
mod tests;
