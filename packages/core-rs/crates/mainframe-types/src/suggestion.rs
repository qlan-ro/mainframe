use crate::validation::RefinementError;
use serde::{Deserialize, Serialize};

/// Visual tint for a repo suggestion tile. `accent` = churn/neutral; `amber` = TODO/warning.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SuggestionTint {
    Accent,
    Amber,
}

/// A single repo-derived starting point shown in the new-session Welcome state.
/// `icon` is a lucide icon name; `prefill` is the composer text inserted on click
/// (never auto-sent). Defined once here and imported by core (endpoint) and ui.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Suggestion {
    pub icon: String,
    pub tint: SuggestionTint,
    pub title: String,
    pub meta: String,
    pub prefill: String,
}

impl Suggestion {
    /// Mirrors the `SuggestionSchema` refinements serde cannot express: the
    /// non-empty (`z.string().min(1)`) constraints on `icon`, `title`, `prefill`.
    /// `meta` is a plain `z.string()` (empty allowed); `tint` is enforced by the
    /// enum during deserialization.
    pub fn validate(&self) -> Result<(), RefinementError> {
        if self.icon.is_empty() {
            return Err(RefinementError::TooShort("icon"));
        }
        if self.title.is_empty() {
            return Err(RefinementError::TooShort("title"));
        }
        if self.prefill.is_empty() {
            return Err(RefinementError::TooShort("prefill"));
        }
        Ok(())
    }
}
