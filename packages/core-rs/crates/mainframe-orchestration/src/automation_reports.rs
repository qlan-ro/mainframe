//! The result of an automation's run, given to the assistant that owns the automation. It is a
//! report like a started chat's, which had ended by the time it is recorded.

use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};

use crate::errors::{ToolError, cap_chars};
use crate::policy::SUMMARY_CAP;
use crate::reports::REPORT_ID_PREFIX;
use crate::service::OrchestrationService;
use crate::tasks::now;

pub struct AutomationReport {
    pub run_id: String,
    /// The assistant's chat.
    pub chat_id: String,
    pub name: String,
    pub failed: bool,
    pub text: String,
}

impl OrchestrationService {
    /// Records the run's result as owed to the assistant's chat and delivers it as soon as the chat
    /// can take it. Repeating a run changes nothing.
    pub async fn report_automation(&self, report: AutomationReport) -> Result<(), ToolError> {
        let task = task_of(&report);
        {
            let _guard = self.task_lock.lock().await;
            if self.tasks.get(&task.id).await?.is_some() {
                return Ok(());
            }
            self.tasks.insert(task.clone()).await?;
            self.announce_task(&task);
            if !self.is_stopping(&task.parent_chat_id) {
                self.release(&task.parent_chat_id);
            }
            self.queue_delivery(&task);
        }
        self.try_flush(&task.parent_chat_id).await;
        Ok(())
    }
}

fn task_of(report: &AutomationReport) -> DelegatedTask {
    let at = now();
    // The clients read the name from this line and hide it (`transcript/markers/agent-message.ts` in client-core).
    let opening = format!(
        "Your automation \"{}\" {}",
        report.name,
        if report.failed {
            "failed. Tell the user what went wrong."
        } else {
            "ran. Always tell the user the result. Its name stands above your reply, so don't say \
             that it ran. If it compares with last time, tell only what is new and leave out what \
             stayed the same, or say in one short sentence that nothing is new."
        }
    );
    let text = cap_chars(&report.text, SUMMARY_CAP);
    DelegatedTask {
        id: format!("{REPORT_ID_PREFIX}run_{}", report.run_id),
        // A run's own chats are out of the assistant's reach, so the report comes from nobody else.
        parent_chat_id: report.chat_id.clone(),
        child_chat_id: report.chat_id.clone(),
        client_request_id: None,
        title: Some(report.name.clone()),
        role: TaskRole::Session,
        status: if report.failed {
            TaskStatus::Failed
        } else {
            TaskStatus::Completed
        },
        depth: 0,
        effort: None,
        summary: Some(format!("{opening}\n\n{text}")),
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Owed,
        created_at: at.clone(),
        updated_at: at.clone(),
        completed_at: Some(at),
    }
}
