//! `AutomationSummary` — the CRUD-route wire shape (wire contract: the UI
//! reads it as `AutomationSummary` in packages/types/src/automation.ts):
//! `description` omits when absent, `projectId` is `string | null`.

use serde::Serialize;

use crate::domain::{AutomationDefinition, AutomationScope, ValidationError};
use crate::store::AutomationRecord;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationSummary {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub scope: AutomationScope,
    pub project_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_run_at: Option<i64>,
    pub enabled: bool,
    pub definition: AutomationDefinition,
    pub created_at: i64,
    pub updated_at: i64,
}

pub(super) fn to_summary(record: &AutomationRecord) -> AutomationSummary {
    AutomationSummary {
        id: record.id.clone(),
        name: record.name.clone(),
        description: record.description.clone(),
        scope: record.scope,
        project_id: record.project_id.clone(),
        next_run_at: None,
        enabled: record.enabled,
        definition: record.definition.clone(),
        created_at: record.created_at,
        updated_at: record.updated_at,
    }
}

/// Validation error message: messages joined with `; `, with a
/// fallback when a validator produced no text.
pub(super) fn join_validation(errors: &[ValidationError]) -> String {
    let joined = errors
        .iter()
        .map(|error| error.message.as_str())
        .collect::<Vec<_>>()
        .join("; ");
    if joined.is_empty() {
        "automation definition is invalid".to_string()
    } else {
        joined
    }
}

use super::{AutomationsEngine, EngineError};
use crate::domain::{SchedulePattern, ScheduleTrigger, Trigger};
use crate::scheduler::{latest_occurrence_at_or_before, next_occurrence, scheduled_for_string};
use crate::triggers::sweep::eligible;
use chrono::Local;

impl AutomationsEngine {
    pub(super) fn check_dates(&self, definition: &AutomationDefinition) -> Result<(), EngineError> {
        for trigger in &definition.triggers {
            if let Trigger::Schedule(s) = trigger
                && matches!(s.schedule, SchedulePattern::Once(_))
                && self.preview_schedule(&s.schedule).is_none()
            {
                return Err(EngineError::Validation {
                    errors: vec![ValidationError {
                        step_id: None,
                        trigger_id: Some(s.id.clone()),
                        level: crate::domain::ValidationLevel::Error,
                        message: "This time has passed. Pick a future date and time.".into(),
                    }],
                });
            }
        }
        Ok(())
    }

    pub fn preview_schedule(&self, pattern: &SchedulePattern) -> Option<i64> {
        next_occurrence(pattern, &self.clock.now().with_timezone(&Local))
            .ok()
            .flatten()
            .map(|at| at.timestamp_millis())
    }

    pub(super) async fn summary(
        &self,
        record: &AutomationRecord,
    ) -> Result<AutomationSummary, EngineError> {
        let mut summary = to_summary(record);
        if record.enabled {
            for trigger in &record.definition.triggers {
                if let Trigger::Schedule(schedule) = trigger {
                    let next = self.next_run(record, schedule).await?;
                    summary.next_run_at = summary.next_run_at.into_iter().chain(next).min();
                }
            }
        }
        Ok(summary)
    }

    async fn next_run(
        &self,
        record: &AutomationRecord,
        trigger: &ScheduleTrigger,
    ) -> Result<Option<i64>, EngineError> {
        let now = self.clock.now().with_timezone(&Local);
        if let Ok(Some(slot)) = latest_occurrence_at_or_before(&trigger.schedule, &now)
            && eligible(
                record.updated_at,
                trigger,
                slot.timestamp_millis(),
                now.timestamp_millis(),
            )
            && !self
                .runs
                .fired(
                    record.id.clone(),
                    format!("{}|{}", trigger.id, scheduled_for_string(&slot)),
                )
                .await?
        {
            return Ok(Some(now.timestamp_millis()));
        }
        Ok(self.preview_schedule(&trigger.schedule))
    }
}
