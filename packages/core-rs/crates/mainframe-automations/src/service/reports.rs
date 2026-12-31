//! An assistant's automations: made on its proposal, and their results given back to it.

use super::news::last_answer;
use super::{AutomationsEngine, EngineError, registration, validated};
use crate::domain::{AutomationCreateInput, AutomationDefinition, Trigger};
use crate::engine::report_note::is_nothing_new;
use crate::store::RunStatus;
use crate::triggers::completion::summarize_run_result;

/// A finished run its assistant has not been told of.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FinishedRun {
    pub run_id: String,
    pub automation_id: String,
    pub automation_name: String,
    pub finished_at: i64,
    pub failed: bool,
    pub nothing_new: bool,
    /// The answer, or the error.
    pub text: String,
}

impl AutomationsEngine {
    /// Whether `input` could be saved, over what is `saved` now.
    pub fn check(
        &self,
        input: &AutomationCreateInput,
        saved: Option<&AutomationDefinition>,
    ) -> Result<(), EngineError> {
        validated(input, saved)?;
        for trigger in &input.definition.triggers {
            if let Trigger::Schedule(trigger) = trigger {
                self.preview_schedule(&trigger.schedule)?;
            }
        }
        self.check_dates(&input.definition, saved)
    }

    /// Creates the automation an assistant proposed under the id it was proposed with. Its results
    /// go to `assistant`. Repeating it changes nothing.
    pub async fn create_for(
        &self,
        id: &str,
        assistant: &str,
        mut input: AutomationCreateInput,
    ) -> Result<(), EngineError> {
        registration::strip(&mut input.definition);
        self.check(&input, None)?;
        let assistant = Some(assistant.to_owned());
        self.automations
            .insert(id.to_owned(), assistant, input)
            .await?;
        Ok(())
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
                finished_at: run.finished_at.unwrap_or(run.started_at),
                failed: run.status == RunStatus::Failed,
                nothing_new: answer.is_some_and(is_nothing_new),
                text: answer.map_or_else(|| summarize_run_result(&run), str::to_owned),
                automation_id: run.automation_id,
                run_id: run.id,
            });
        }
        Ok(found)
    }
}
