//! The one delivery each finished task owes its parent: queued in the outbox,
//! then delivered as a message, read through a tool, or dropped.

use mainframe_types::events::DaemonEvent;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery};

use crate::calls::CallCtx;
use crate::errors::{ErrorCode, PortError, ToolError};
use crate::outbox::{OutboxEntry, OutboxKind, SteerAttempt};
use crate::reports::is_report;
use crate::service::OrchestrationService;
use crate::tasks::now;

pub(crate) fn result_body(task: &DelegatedTask) -> String {
    let text = mainframe_types::orchestration::QueuedTaskResult::answer(
        task.error.as_deref(),
        task.summary.as_deref(),
    );
    let effort = task
        .effort
        .map(|level| format!(" effort=\"{}\"", level.as_str()))
        .unwrap_or_default();
    format!(
        "<mainframe-task-result task=\"{}\" chat=\"{}\" status=\"{}\"{effort}>\n\
         {text}\n</mainframe-task-result>",
        task.id,
        task.child_chat_id,
        task.status.as_str()
    )
}

impl OrchestrationService {
    pub(crate) async fn save(&self, task: &DelegatedTask) -> Result<(), ToolError> {
        self.tasks.update(task.clone()).await?;
        self.announce_task(task);
        Ok(())
    }

    pub(crate) fn announce_task(&self, task: &DelegatedTask) {
        self.port.chat_changed(&task.parent_chat_id);
        // Clients list what this event names as nested tasks.
        if is_report(task) {
            return;
        }
        self.port
            .emit(DaemonEvent::DelegatedTaskUpdated { task: task.clone() });
        self.port.chat_changed(&task.child_chat_id);
    }

    pub(crate) fn queue_delivery(&self, task: &DelegatedTask) {
        self.queue_delivery_as(task, None);
    }

    /// Queues `task`'s result, still settling the steer `steer` names when
    /// the previous daemon sent one.
    fn queue_delivery_as(&self, task: &DelegatedTask, steer: Option<SteerAttempt>) {
        let kind = OutboxKind::TaskResult {
            task_id: task.id.clone(),
        };
        let fallback = if is_report(task) {
            "Session"
        } else {
            "Sub-agent"
        };
        self.outbox.push_as(
            &task.parent_chat_id,
            &task.child_chat_id,
            kind,
            result_body(task),
            task.title.as_deref().unwrap_or(fallback),
            steer,
        );
    }

    /// The parent read the terminal result through a tool, so the message
    /// delivery is no longer owed.
    pub(crate) async fn acknowledge(
        &self,
        ctx: &CallCtx,
        task: DelegatedTask,
    ) -> Result<DelegatedTask, ToolError> {
        let task = {
            let _flush = self.flush_lock.lock().await;
            let _task = self.task_lock.lock().await;
            let task = self.find_task(&task.id).await?;
            self.acknowledge_locked(ctx, task).await?
        };
        Ok(self.withdraw_read_result(ctx, task).await)
    }

    /// Acknowledges an owed result; a queued one is [`Self::withdraw_read_result`]'s.
    pub(crate) async fn acknowledge_locked(
        &self,
        ctx: &CallCtx,
        mut task: DelegatedTask,
    ) -> Result<DelegatedTask, ToolError> {
        // With nobody left to read the reply, the message still has to come.
        if ctx.abandoned.is_cancelled()
            || !task.status.is_terminal()
            || task.delivery != TaskDelivery::Owed
        {
            return Ok(task);
        }
        task.delivery = TaskDelivery::Acknowledged;
        task.updated_at = now();
        self.tasks.update(task.clone()).await?;
        self.outbox.drop_task(&task.id);
        self.announce_task(&task);
        Ok(task)
    }

    /// Takes a result read here out of the parent's queue unless it went out.
    /// Called without the flush and task locks: the queue's lock is awaited.
    pub(crate) async fn withdraw_read_result(
        &self,
        ctx: &CallCtx,
        mut task: DelegatedTask,
    ) -> DelegatedTask {
        if !task.status.is_terminal() || task.delivery != TaskDelivery::Queued {
            return task;
        }
        let wanted = || !ctx.abandoned.is_cancelled();
        let port = &self.port;
        let Some(at) = port
            .withdraw_task_result(&task.parent_chat_id, &task.id, &wanted)
            .await
        else {
            return task;
        };
        task.delivery = TaskDelivery::Acknowledged;
        task.updated_at = at;
        self.outbox.drop_task(&task.id);
        self.announce_task(&task);
        task
    }

    /// Records where each task result among `entries` ended up.
    pub(crate) async fn set_delivery(&self, entries: &[OutboxEntry], delivery: TaskDelivery) {
        for entry in entries {
            let OutboxKind::TaskResult { task_id } = &entry.kind else {
                continue;
            };
            match self.record_delivery(task_id, delivery).await {
                // The row went with its chat, so there is nothing to record.
                Err(err) if err.code == ErrorCode::TaskNotFound => {}
                Err(err) => {
                    tracing::warn!(task_id, error = %err, "failed to record a task delivery")
                }
                Ok(()) => {}
            }
        }
    }

    async fn record_delivery(
        &self,
        task_id: &str,
        delivery: TaskDelivery,
    ) -> Result<(), ToolError> {
        let mut task = self.find_task(task_id).await?;
        task.delivery = delivery;
        task.updated_at = now();
        self.save(&task).await
    }

    /// Boot: hold owed results until each parent resumes or gets a new message.
    /// A steer sent without a receipt keeps its input id, so the parent's
    /// transcript decides it (`steer_delivery.rs`) instead of a second send.
    pub async fn reconcile_boot(&self) {
        match self.reconcile_tasks().await {
            Ok((interrupted, owed)) => {
                tracing::info!(interrupted, owed, "delegated tasks reconciled at boot");
            }
            Err(err) => {
                tracing::error!(error = %err, "failed to reconcile delegated tasks at boot");
            }
        }
    }

    async fn reconcile_tasks(&self) -> Result<(usize, usize), PortError> {
        let unfinished = self.tasks.nonterminal().await?;
        let interrupted = self.tasks.interrupt_unfinished().await?;
        for task in &unfinished {
            self.port.chat_changed(&task.parent_chat_id);
            self.port.chat_changed(&task.child_chat_id);
        }
        let owed = self.tasks.owed().await?;
        let attempts = self.tasks.owed_steer_attempts().await?;
        for task in &owed {
            self.hold(&task.parent_chat_id);
            let steer = attempts
                .iter()
                .find(|(task_id, _)| *task_id == task.id)
                .map(|(_, input_id)| SteerAttempt {
                    input_id: input_id.clone(),
                    awaiting: false,
                });
            self.queue_delivery_as(task, steer);
        }
        Ok((interrupted, owed.len()))
    }
}
