//! An assistant's automations: made on its proposal, and their results given back to it.

use super::news::last_answer;
use super::{AutomationsEngine, EngineError};
use crate::domain::AutomationCreateInput;
use crate::store::RunStatus;
use crate::triggers::completion::summarize_run_result;

/// A finished run its assistant has not been told of.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinishedRun {
    pub run_id: String,
    pub automation_id: String,
    pub automation_name: String,
    pub failed: bool,
    /// The answer, or the error.
    pub text: String,
}

impl AutomationsEngine {
    /// Creates the automation an assistant proposed under the id it was proposed with. Its results
    /// go to `assistant`. Repeating it changes nothing.
    pub async fn create_for(
        &self,
        id: &str,
        assistant: &str,
        input: AutomationCreateInput,
    ) -> Result<(), EngineError> {
        let assistant = Some(assistant.to_owned());
        self.save_new(id.to_owned(), assistant, input)
            .await
            .map(drop)
    }

    pub async fn unreported_runs(&self) -> Result<Vec<FinishedRun>, EngineError> {
        let mut found = Vec::new();
        for run in self.runs.unreported().await? {
            let Some(automation) = self.automations.get(&run.automation_id).await? else {
                continue;
            };
            let answer = last_answer(&run);
            found.push(FinishedRun {
                automation_name: automation.name,
                failed: run.status == RunStatus::Failed,
                text: answer.map_or_else(|| summarize_run_result(&run), str::to_owned),
                automation_id: run.automation_id,
                run_id: run.id,
            });
        }
        Ok(found)
    }
}
