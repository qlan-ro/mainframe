//! Checks an automation and saves it.

use super::{AutomationSummary, AutomationsEngine, EngineError, registration};
use crate::domain::{
    AutomationCreateInput, AutomationDefinition, Trigger, ValidationLevel, validate_save,
};
use crate::error::StoreError;
use crate::store::AutomationRecord;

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

    pub async fn create(
        &self,
        input: AutomationCreateInput,
    ) -> Result<AutomationSummary, EngineError> {
        let record = self.save_new(nanoid::nanoid!(), None, input).await?;
        self.summary(&record).await
    }

    pub(super) async fn save_new(
        &self,
        id: String,
        assistant: Option<String>,
        mut input: AutomationCreateInput,
    ) -> Result<AutomationRecord, EngineError> {
        registration::strip(&mut input.definition);
        self.check(&input, None)?;
        Ok(self.automations.insert(id, assistant, input).await?)
    }

    pub async fn update(
        &self,
        id: &str,
        expected_updated_at: i64,
        mut input: AutomationCreateInput,
    ) -> Result<AutomationSummary, EngineError> {
        registration::strip(&mut input.definition);
        let saved = self.automations.get(id).await?;
        let saved = saved.ok_or_else(|| StoreError::NotFound {
            kind: "automation",
            id: id.to_string(),
        })?;
        if saved.updated_at != expected_updated_at {
            return Err(StoreError::AutomationChanged.into());
        }
        validated(&input, Some(&saved.definition))?;
        self.check_dates(&input.definition, Some(&saved.definition))?;
        let record = self
            .automations
            .update(id, expected_updated_at, input)
            .await?;
        self.forget_step_tokens(&saved.definition).await;
        self.summary(&record).await
    }
}

fn validated(
    input: &AutomationCreateInput,
    saved: Option<&AutomationDefinition>,
) -> Result<(), EngineError> {
    let errors: Vec<_> = validate_save(&input.definition, saved)
        .into_iter()
        .filter(|e| e.level == ValidationLevel::Error)
        .collect();
    if errors.is_empty() {
        Ok(())
    } else {
        Err(EngineError::Validation { errors })
    }
}
