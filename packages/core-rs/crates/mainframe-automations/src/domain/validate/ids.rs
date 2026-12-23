//! Step ids: present, unique, and in the charset the checkpoint relies on.

use std::collections::BTreeSet;

use mainframe_types::ids::is_safe_identifier;

use crate::domain::automation::AutomationDefinition;

use super::{ValidationError, for_each_step};

pub(super) fn validate_step_ids(
    definition: &AutomationDefinition,
    errors: &mut Vec<ValidationError>,
) {
    let mut seen = BTreeSet::new();
    let mut duplicated = BTreeSet::new();
    for_each_step(&definition.steps, &mut |step| {
        let id = step.id();
        if id.trim().is_empty() {
            errors.push(ValidationError::on_step(
                id,
                "Every step needs an id.".to_string(),
            ));
            return;
        }
        if !seen.insert(id.to_string()) {
            duplicated.insert(id.to_string());
        }
        // Checkpoint keys append `#<i>` and `@<marker>` to a step id, so the id
        // itself must never carry either character.
        if !is_safe_identifier(id) {
            errors.push(ValidationError::on_step(
                id,
                "Step ids can only use letters, numbers, underscores, and hyphens.".to_string(),
            ));
        }
    });
    for id in &duplicated {
        errors.push(ValidationError::on_step(
            id,
            format!("Two steps share the id \"{id}\" — step ids must be unique."),
        ));
    }
}
