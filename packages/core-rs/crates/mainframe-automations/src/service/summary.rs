//! `AutomationSummary` — the CRUD-route wire shape (wire contract: the UI
//! reads it as `AutomationSummary` in packages/types/src/automation.ts):
//! `description` omits when absent, `projectId` is `string | null`.

use chrono::Local;
use serde::Serialize;

use super::{AutomationsEngine, EngineError};
use crate::domain::{
    AutomationDefinition, AutomationScope, SchedulePattern, ScheduleTrigger, Trigger,
    ValidationError, ValidationLevel,
};
use crate::scheduler::{
    ScheduleError, latest_occurrence_at_or_before, next_occurrence, scheduled_for_string,
};
use crate::store::AutomationRecord;
use crate::triggers::sweep::eligible;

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

impl AutomationsEngine {
    /// A one-off has to lie ahead, unless it is stored like this already: it
    /// may have run, and the rest of the automation stays editable.
    pub(super) fn check_dates(
        &self,
        definition: &AutomationDefinition,
        saved: Option<&AutomationDefinition>,
    ) -> Result<(), EngineError> {
        for trigger in &definition.triggers {
            let Trigger::Schedule(s) = trigger else {
                continue;
            };
            let stored = saved.is_some_and(|saved| saved.triggers.iter().any(|t| same_time(t, s)));
            if stored || !matches!(s.schedule, SchedulePattern::Once(_)) {
                continue;
            }
            if self.upcoming(&s.schedule).map_err(invalid)?.is_empty() {
                let message = "This time has passed. Pick a future date and time.";
                return Err(rejected(Some(s.id.clone()), message.into()));
            }
        }
        Ok(())
    }

    /// The next two runs of a schedule; none once a one-off has passed.
    pub fn preview_schedule(&self, pattern: &SchedulePattern) -> Result<Vec<i64>, EngineError> {
        self.upcoming(pattern).map_err(invalid)
    }

    fn upcoming(&self, pattern: &SchedulePattern) -> Result<Vec<i64>, ScheduleError> {
        let mut after = self.clock.now().with_timezone(&Local);
        let mut runs = Vec::new();
        while runs.len() < 2 {
            let Some(at) = next_occurrence(pattern, &after)? else {
                break;
            };
            runs.push(at.timestamp_millis());
            after = at;
        }
        Ok(runs)
    }

    pub(super) async fn summary(
        &self,
        record: &AutomationRecord,
    ) -> Result<AutomationSummary, EngineError> {
        let mut summary = to_summary(record);
        let triggers = &record.definition.triggers;
        if !triggers.iter().any(|t| matches!(t, Trigger::Schedule(_))) {
            return Ok(summary);
        }
        if self.automations.armed(&record.id).await?.is_some() {
            for trigger in triggers {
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
                .automations
                .settled(
                    &record.id,
                    &format!("{}|{}", trigger.id, scheduled_for_string(&slot)),
                )
                .await?
        {
            return Ok(Some(now.timestamp_millis()));
        }
        let upcoming = self.upcoming(&trigger.schedule).unwrap_or_default();
        Ok(upcoming.first().copied())
    }
}

fn same_time(saved: &Trigger, trigger: &ScheduleTrigger) -> bool {
    matches!(saved, Trigger::Schedule(s) if s.id == trigger.id && s.schedule == trigger.schedule)
}

fn rejected(trigger_id: Option<String>, message: String) -> EngineError {
    EngineError::Validation {
        errors: vec![ValidationError {
            step_id: None,
            trigger_id,
            level: ValidationLevel::Error,
            message,
        }],
    }
}

fn invalid(err: ScheduleError) -> EngineError {
    rejected(None, err.to_string())
}
