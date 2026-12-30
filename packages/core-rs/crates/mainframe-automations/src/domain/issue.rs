//! One problem with a definition, pinned to the step or trigger it is about.

use serde::Serialize;

/// How much an issue costs the user. Only `Error` blocks a save; a `Warning` is
/// reported and saved anyway.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ValidationLevel {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationError {
    /// `None` for automation-level and trigger issues (serialized as `null`).
    pub step_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trigger_id: Option<String>,
    pub level: ValidationLevel,
    pub message: String,
}

impl ValidationError {
    pub(super) fn automation(message: &str) -> Self {
        Self {
            step_id: None,
            trigger_id: None,
            level: ValidationLevel::Error,
            message: message.to_string(),
        }
    }

    pub(super) fn step(step_id: &str, level: ValidationLevel, message: String) -> Self {
        Self {
            step_id: Some(step_id.to_string()),
            trigger_id: None,
            level,
            message,
        }
    }

    pub(super) fn trigger(trigger_id: &str, level: ValidationLevel, message: String) -> Self {
        Self {
            step_id: None,
            trigger_id: Some(trigger_id.to_string()),
            level,
            message,
        }
    }
}
