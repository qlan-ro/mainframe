//! A token stored for one step alone. No screen lists these, so one goes with
//! the last step that names it.

use std::collections::HashSet;

use crate::domain::validate::for_each_step;
use crate::domain::{AutomationDefinition, Step};

use super::AutomationsEngine;

/// How the editor labels a token of one step (`credentialTarget`).
const STEP_TOKEN_PREFIX: &str = "step-";

impl AutomationsEngine {
    /// Deletes the step tokens `before` named that no saved automation names
    /// any more. The save or delete is done by then, so a failure is logged.
    pub(super) async fn forget_step_tokens(&self, before: &AutomationDefinition) {
        let named = step_tokens(before);
        if named.is_empty() {
            return;
        }
        let saved = match self.automations.list().await {
            Ok(saved) => saved,
            Err(error) => {
                tracing::warn!(%error, "unused step tokens were not looked for");
                return;
            }
        };
        let in_use: HashSet<&str> = saved
            .iter()
            .flat_map(|automation| step_tokens(&automation.definition))
            .collect();
        for label in named.difference(&in_use) {
            if let Err(error) = self.credentials.delete(label).await {
                tracing::warn!(label, %error, "an unused step token was not deleted");
            }
        }
    }
}

fn step_tokens(definition: &AutomationDefinition) -> HashSet<&str> {
    let mut labels = HashSet::new();
    for_each_step(&definition.steps, &mut |step| {
        if let Step::RunAction(action) = step
            && let Some(label) = action.credential.as_deref()
            && label.starts_with(STEP_TOKEN_PREFIX)
        {
            labels.insert(label);
        }
    });
    labels
}
