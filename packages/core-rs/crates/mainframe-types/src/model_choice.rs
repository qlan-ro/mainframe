//! What runs when a chat leaves its model or effort open.

use crate::adapter::{AdapterModel, EffortLevel};

impl EffortLevel {
    /// The wire name.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Minimal => "minimal",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Xhigh => "xhigh",
            Self::Max => "max",
            Self::Ultra => "ultra",
        }
    }
}

/// The model and effort a provider's own CLI configuration sets (Codex
/// `config.toml`). `None` fields are not configured there.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CliDefaults {
    pub model: Option<String>,
    pub effort: Option<EffortLevel>,
}

/// The catalog entry for a chat's stored model id. An id the catalog does not
/// list (unset, `default`, an alias) runs what the CLI is configured for, else
/// the catalog's default model.
#[must_use]
pub fn catalog_model<'a>(
    models: &'a [AdapterModel],
    id: Option<&str>,
    cli: Option<&CliDefaults>,
) -> Option<&'a AdapterModel> {
    let find = |id: &str| models.iter().find(|m| m.id == id);
    let configured = || match id {
        None | Some("" | "default") => cli.and_then(|c| c.model.as_deref()).and_then(find),
        Some(_) => None,
    };
    id.and_then(find)
        .or_else(configured)
        .or_else(|| models.iter().find(|m| m.is_default == Some(true)))
}

/// A stand-in for a model no catalog lists: it advertises no capabilities.
#[must_use]
pub fn unlisted_model(id: &str) -> AdapterModel {
    AdapterModel {
        id: id.to_string(),
        label: id.to_string(),
        description: None,
        resolved_model: None,
        context_window: None,
        is_default: None,
        is_older: None,
        group: None,
        supported_efforts: None,
        default_effort: None,
        supports_fast: None,
        supports_ultracode: None,
        supports_adaptive_thinking: None,
        supports_personality: None,
    }
}
