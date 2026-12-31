//! Task operations the tools share: the Stop cascade, the `TaskResult` shape,
//! and blocking on a task.

use std::time::Duration;

use mainframe_types::orchestration::{DelegatedTask, TaskStatus, TaskWorkState};
use serde_json::{Value, json};

use crate::calls::CallCtx;
use crate::errors::{PortError, ToolError};
use crate::outcome::Outcome;
use crate::ports::BoxFuture;
use crate::ports::ChatView;
use crate::reports::report_of;
use crate::service::OrchestrationService;
use crate::state::ChatState;
use crate::waiter::{WaitEnd, wait_for};

/// Why a task ended when the person stopped just that one. Its parent is told.
pub(crate) const STOPPED_BY_PERSON: &str =
    "The user stopped this task. Go on without it and don't start it again.";

/// Why a blocking task read returned.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WaitReturned {
    Terminal,
    WaitingForPermission,
    Timeout,
}

impl WaitReturned {
    fn as_str(self) -> &'static str {
        match self {
            Self::Terminal => "terminal",
            Self::WaitingForPermission => "waiting_for_permission",
            Self::Timeout => "timeout",
        }
    }
}

impl OrchestrationService {
    /// Steps 1–3 of a Stop on `chat_id` (the caller performs step 4, the turn
    /// interrupt): end its in-flight calls and refuse late ones, cancel what
    /// it delegated (deepest first), and drop every message held for it but the
    /// reports of the chats it started: those run on. They wait for its next
    /// turn, so the Stop does not end in a new one. Returns the cancelled task ids.
    pub async fn cascade_stop(&self, chat_id: &str, reason: Option<&str>) -> Vec<String> {
        self.begin_stop(chat_id).await;
        let cancelled = self
            .cancel_delegated(chat_id.to_string(), reason.map(str::to_string))
            .await;
        let dropped = self
            .drop_held_messages(chat_id, |entry| report_of(entry).is_none())
            .await;
        if self.outbox.has_for(chat_id) {
            self.hold(chat_id);
        }
        if dropped > 0 || !cancelled.is_empty() {
            tracing::info!(
                chat_id,
                dropped,
                cancelled = cancelled.len(),
                "stop cascaded"
            );
        }
        cancelled
    }

    fn cancel_delegated(
        &self,
        parent: String,
        reason: Option<String>,
    ) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async move {
            let tasks = match self.tasks.by_parent(&parent, u32::MAX).await {
                Ok(tasks) => tasks,
                Err(err) => {
                    tracing::error!(
                        chat_id = parent,
                        error = %err,
                        "failed to read the tasks a Stop must cancel",
                    );
                    return Vec::new();
                }
            };
            let mut cancelled = Vec::new();
            for task in tasks.into_iter().filter(|t| !t.status.is_terminal()) {
                cancelled.extend(self.cancel_task(task, reason.clone()).await);
            }
            cancelled
        })
    }

    /// Cancels one task after everything below it. Returns every id cancelled.
    /// A task that finished first keeps its outcome and its delivery.
    pub(crate) async fn cancel_task(
        &self,
        task: DelegatedTask,
        reason: Option<String>,
    ) -> Vec<String> {
        let mut cancelled = Vec::new();
        if let Err(err) = self.try_cancel_task(&task, reason, &mut cancelled).await {
            tracing::warn!(
                chat_id = task.child_chat_id,
                task_id = task.id,
                error = %err,
                "failed to record a cancelled task"
            );
        }
        cancelled
    }

    pub(crate) async fn try_cancel_task(
        &self,
        task: &DelegatedTask,
        reason: Option<String>,
        cancelled: &mut Vec<String>,
    ) -> Result<(), ToolError> {
        // Record first so the child's idle event cannot win the race with cancellation.
        let recorded = self.record_cancelled(&task.id, reason.clone()).await;
        if matches!(recorded, Ok(false)) {
            return Ok(());
        }
        let child = &task.child_chat_id;
        self.begin_stop(child).await;
        cancelled.extend(self.cancel_delegated(child.clone(), reason).await);
        let _ = /* expected */ self.port.interrupt(child).await;
        recorded?;
        cancelled.push(task.id.clone());
        Ok(())
    }

    /// False when the task was already terminal.
    async fn record_cancelled(
        &self,
        task_id: &str,
        reason: Option<String>,
    ) -> Result<bool, ToolError> {
        let guard = self.task_lock.lock().await;
        let mut task = self.find_task(task_id).await?;
        if task.status.is_terminal() {
            return Ok(false);
        }
        let told = reason.as_deref() == Some(STOPPED_BY_PERSON);
        task.cancel_reason = reason;
        let outcome = Outcome {
            status: TaskStatus::Cancelled,
            summary: task.summary.take(),
            error: told.then(|| STOPPED_BY_PERSON.to_owned()),
        };
        self.finalize(&guard, task, outcome).await?;
        Ok(true)
    }

    /// User-facing cancellation, scoped to the task's parent chat: false when
    /// the task is not that chat's. The parent hears of it at once, unless the
    /// person stopped everything (`silent`).
    pub async fn cancel_task_for_parent(
        &self,
        parent_chat_id: &str,
        task_id: &str,
        silent: bool,
    ) -> Result<bool, PortError> {
        let task = match self.tasks.get(task_id).await? {
            Some(task) if task.parent_chat_id == parent_chat_id => task,
            _ => return Ok(false),
        };
        if !task.status.is_terminal() {
            let reason = (!silent).then(|| STOPPED_BY_PERSON.to_owned());
            self.try_cancel_task(&task, reason, &mut Vec::new()).await?;
            self.try_flush(parent_chat_id).await;
        }
        Ok(true)
    }

    /// Keeps the effort on the row: the session that knows it goes away when the child offloads.
    pub(crate) async fn record_effort(
        &self,
        mut task: DelegatedTask,
        child: &ChatView,
    ) -> Result<DelegatedTask, ToolError> {
        if let Some(effort) = child.effort
            && effort != task.effort
        {
            task.effort = effort;
            self.tasks.update(task.clone()).await?;
        }
        Ok(task)
    }

    pub(crate) async fn work_state(
        &self,
        task: &DelegatedTask,
    ) -> Result<TaskWorkState, ToolError> {
        Ok(if task.status.is_terminal() {
            TaskWorkState::ResultAvailable
        } else if self.awaits_subtask_results(&task.child_chat_id).await? {
            TaskWorkState::WaitingForChildren
        } else {
            TaskWorkState::Working
        })
    }

    /// The `TaskResult` shape.
    pub(crate) async fn task_result(
        &self,
        task: &DelegatedTask,
        returned: Option<WaitReturned>,
    ) -> Result<Value, ToolError> {
        let child = match self.port.chat(&task.child_chat_id).await {
            Ok(child) => child,
            Err(err) => {
                tracing::warn!(
                    chat_id = task.child_chat_id,
                    task_id = task.id,
                    error = %err,
                    "could not read child details for a task result"
                );
                None
            }
        };
        Ok(json!({
            "taskId": task.id,
            "childChatId": task.child_chat_id,
            "title": task.title,
            "role": task.role,
            "status": task.status,
            "workState": self.work_state(task).await?,
            "adapterId": child.as_ref().map(|c| c.adapter_id.clone()),
            "model": child.as_ref().and_then(|c| c.model.clone()),
            "effort": task.effort,
            "permissionMode": child.as_ref().map(|c| c.permission_mode),
            "planMode": child.as_ref().map(|c| c.plan_mode),
            "depth": task.depth,
            "summary": task.summary,
            "error": task.error,
            "waitReturned": returned.map(WaitReturned::as_str),
            "createdAt": task.created_at,
            "completedAt": task.completed_at,
        }))
    }

    /// Blocks until the task is terminal, its child waits on a permission
    /// answer, or `timeout` passes. A terminal result read here is
    /// acknowledged, so it is not delivered again as a message.
    pub(crate) async fn wait_task(
        &self,
        ctx: &CallCtx,
        task_id: &str,
        timeout: Duration,
    ) -> Result<(DelegatedTask, WaitReturned), ToolError> {
        let watched = [self.find_task(task_id).await?.child_chat_id];
        let probe = || async {
            let task = self.advance(task_id, None).await.ok()?;
            if task.status.is_terminal() {
                return Some((task, WaitReturned::Terminal));
            }
            let child = self.port.chat(&task.child_chat_id).await.ok().flatten()?;
            (self.state_of(&child) == ChatState::WaitingForPermission)
                .then_some((task, WaitReturned::WaitingForPermission))
        };
        let (task, returned) = match wait_for(self, ctx, timeout, &watched, probe).await {
            WaitEnd::Matched(found) => found,
            WaitEnd::TimedOut => (self.find_task(task_id).await?, WaitReturned::Timeout),
            WaitEnd::Cancelled => return Err(CallCtx::wait_cancelled()),
        };
        Ok((self.acknowledge(ctx, task).await?, returned))
    }
}

#[cfg(test)]
#[path = "tasks_ops_tests.rs"]
mod tests;
