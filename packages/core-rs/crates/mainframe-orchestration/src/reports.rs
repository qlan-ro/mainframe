//! Reports from started chats. A chat `chat_launch` started, or `chat_send`
//! continued, stays an ordinary chat: it only owes the chat that started it
//! one report per piece of work. That report is a `delegated_tasks` row with
//! the role `session`, so it ends, is delivered and survives a restart exactly
//! as a task's result does.

use mainframe_types::chat::ChatStatus;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};
use mainframe_types::sync::LockExt as _;

use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::outbox::{OutboxEntry, OutboxKind};
use crate::outcome::Outcome;
use crate::ports::ChatView;
use crate::service::OrchestrationService;
use crate::state::{AgentMessageKind, ChatState, wrap_agent_message};
use crate::steer_text::random_id;
use crate::tasks::now;

/// Tells a report whose row went with its chat from a deleted task's result.
pub(crate) const REPORT_ID_PREFIX: &str = "report_";

pub(crate) fn is_report(task: &DelegatedTask) -> bool {
    task.role == TaskRole::Session
}

/// Whether `target` reports to `caller`: the one started the other, as no task.
pub(crate) fn reports_to(target: &ChatView, caller: &ChatView) -> bool {
    target.created_by_chat_id.as_ref() == Some(&caller.id)
        && target.task_id.is_none()
        // A finished run has nobody to read the report it would wake up for.
        && !caller.in_automation_run
}

impl OrchestrationService {
    /// Whether `chat_id` still waits for a task or a started chat.
    pub(crate) async fn awaits_subtask_results(&self, chat_id: &str) -> Result<bool, ToolError> {
        Ok(!self.tasks.awaited(chat_id).await?.is_empty())
    }

    /// Has `child` report to `caller` when the work it was just sent is over.
    /// Work sent while a report is still open joins that report. False when
    /// it could not be recorded: the message is out, so the call must not fail.
    pub(crate) async fn expect_report(&self, caller: &ChatView, child: &ChatView) -> bool {
        match self.open_report(caller, child).await {
            Ok(()) => true,
            Err(err) => {
                tracing::warn!(chat_id = child.id, error = %err, "failed to record a report a chat owes");
                false
            }
        }
    }

    async fn open_report(&self, caller: &ChatView, child: &ChatView) -> Result<(), ToolError> {
        let report = {
            let _guard = self.task_lock.lock().await;
            if self.tracked_task(&child.id).is_some() {
                return Ok(());
            }
            let report = new_report(caller, child);
            self.tasks.insert(report.clone()).await?;
            self.track_child(&report);
            self.announce_task(&report);
            report
        };
        // Catches a chat that finished before it was tracked.
        if let Err(err) = self.advance(&report.id, None).await {
            tracing::warn!(chat_id = child.id, error = %err, "failed to advance a report");
        }
        Ok(())
    }

    /// `caller` stopped `child` itself, so it needs no report of that.
    pub(crate) async fn close_report(&self, caller: &str, child: &str) -> Result<(), ToolError> {
        let guard = self.task_lock.lock().await;
        let Some(id) = self.tracked_task(child) else {
            return Ok(());
        };
        let report = self.find_task(&id).await?;
        if is_report(&report) && report.parent_chat_id == caller && !report.status.is_terminal() {
            self.finalize(&guard, report, unreported()).await?;
        }
        Ok(())
    }

    /// What `child` owes the reading chat, once its state was read there: an
    /// outcome or a permission request read this way is not sent again.
    pub(crate) async fn read_report(
        &self,
        ctx: &CallCtx,
        child: &str,
        state: ChatState,
    ) -> Result<Option<DelegatedTask>, ToolError> {
        let mut latest = None;
        for report in self.tasks.awaited(&ctx.caller.chat_id).await? {
            if !is_report(&report) || report.child_chat_id != child {
                continue;
            }
            latest = Some(match state {
                _ if report.status.is_terminal() => self.advance_for_read(ctx, &report.id).await?,
                ChatState::Idle | ChatState::Ended => {
                    self.advance_for_read(ctx, &report.id).await?
                }
                ChatState::WaitingForPermission if !ctx.abandoned.is_cancelled() => {
                    self.told_waiting.lock_recover().insert(report.id.clone());
                    self.outbox.drop_waiting(&report.id);
                    report
                }
                _ => report,
            });
        }
        Ok(latest)
    }

    /// Tells the starting chat, once per report, that `child` waits for the
    /// person. A notice still held when the wait ends is taken back.
    pub(crate) fn note_waiting(&self, report: &DelegatedTask, child: &ChatView) {
        if !is_report(report) {
            return;
        }
        if report.status != TaskStatus::Waiting {
            if self.outbox.drop_waiting(&report.id) {
                self.told_waiting.lock_recover().remove(&report.id);
            }
            return;
        }
        if !self.told_waiting.lock_recover().insert(report.id.clone()) {
            return;
        }
        let needs = match &child.pending_permission {
            Some(gate) => format!("needs the user's answer ({})", gate.tool_name),
            None => "needs a key from the user".to_owned(),
        };
        let text = format!(
            "This session {needs} before it can go on. Only the user can give it, in that \
             session. Tell them, then end your turn: its result still arrives here."
        );
        self.outbox.push(
            &report.parent_chat_id,
            &child.id,
            OutboxKind::Waiting {
                task_id: report.id.clone(),
            },
            wrap_agent_message(&child.id, AgentMessageKind::Send, &text),
            &text,
        );
    }

    /// How a task or report ends whose chat was deleted. For a report, archiving
    /// counts too: nobody asks for the outcome of a chat they closed, except a
    /// chat whose own result depends on it.
    pub(crate) fn gone_outcome(&self, task: &DelegatedTask) -> Outcome {
        if !is_report(task) {
            return Outcome::without_summary(TaskStatus::Failed, "The task's chat was deleted.");
        }
        if self.tracked_task(&task.parent_chat_id).is_none() {
            return unreported();
        }
        Outcome::without_summary(
            TaskStatus::Interrupted,
            "The session was closed before it finished.",
        )
    }

    /// A close stops the CLI well before the chat reads as closed, so the idle
    /// chat seen until then is no outcome. A later event or tick finds how it ended.
    pub(crate) async fn is_closing_or_closed(&self, chat_id: &str) -> Result<bool, ToolError> {
        let chat = self.port.chat(chat_id).await?;
        Ok(chat.is_none_or(|chat| chat.closing || chat.status == ChatStatus::Archived))
    }

    /// Whether `report` covers work sent after the turn an Interrupted event
    /// tells of: that event can arrive once the chat has its next message.
    pub(crate) fn outlives_interrupt(&self, report: &DelegatedTask, child: &ChatView) -> bool {
        let sent = |entry: &OutboxEntry| entry.kind == OutboxKind::Send;
        is_report(report)
            && (child.turn_running() || self.outbox.list_for(&child.id).iter().any(sent))
    }

    /// Whether what is held for `chat_id` is work it is about to do. A report
    /// on hold is not: it waits for a turn someone else starts.
    pub(crate) fn has_work_held(&self, chat_id: &str) -> bool {
        let on_hold = self.is_held(chat_id);
        let held = self.outbox.list_for(chat_id);
        held.iter()
            .any(|entry| !on_hold || report_of(entry).is_none())
    }

    pub(crate) fn forget_waiting(&self, report: &DelegatedTask) {
        self.outbox.drop_waiting(&report.id);
        self.told_waiting.lock_recover().remove(&report.id);
    }

    /// Drops the reports held for `target` whose chat was archived or deleted
    /// since, unless `target` owes a result of its own that needs them. The
    /// caller holds `flush_lock`.
    pub(crate) async fn drop_closed_reports(&self, target: &str) {
        if self.tracked_task(target).is_some() {
            return;
        }
        for entry in self.outbox.list_for(target) {
            let Some(task_id) = report_of(&entry).filter(|_| entry.steer.is_none()) else {
                continue;
            };
            let closed = match self.port.chat(&entry.from_chat_id).await {
                Ok(child) => child.is_none_or(|chat| self.state_of(&chat) == ChatState::Archived),
                Err(_) => false,
            };
            if closed {
                self.outbox.drop_task(task_id);
                self.outbox.drop_waiting(task_id);
                self.set_delivery(&[entry], TaskDelivery::Dropped).await;
            }
        }
    }
}

/// The report a held entry belongs to, if any.
pub(crate) fn report_of(entry: &OutboxEntry) -> Option<&str> {
    match &entry.kind {
        OutboxKind::TaskResult { task_id } | OutboxKind::Waiting { task_id } => Some(task_id),
        OutboxKind::Send | OutboxKind::Notice => None,
    }
    .map(String::as_str)
    .filter(|task_id| task_id.starts_with(REPORT_ID_PREFIX))
}

/// An ending the starting chat is not told about.
fn unreported() -> Outcome {
    Outcome {
        status: TaskStatus::Cancelled,
        summary: None,
        error: None,
    }
}

fn new_report(caller: &ChatView, child: &ChatView) -> DelegatedTask {
    let at = now();
    DelegatedTask {
        id: format!("{REPORT_ID_PREFIX}{}", random_id()),
        parent_chat_id: caller.id.clone(),
        child_chat_id: child.id.clone(),
        client_request_id: None,
        title: child.title.clone(),
        role: TaskRole::Session,
        status: TaskStatus::Running,
        depth: 0,
        effort: None,
        summary: None,
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Pending,
        created_at: at.clone(),
        updated_at: at,
        completed_at: None,
    }
}

#[cfg(test)]
#[path = "reports_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "reports_waiting_tests.rs"]
mod waiting_tests;

#[cfg(test)]
#[path = "reports_stop_tests.rs"]
mod stop_tests;
