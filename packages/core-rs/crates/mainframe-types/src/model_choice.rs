//! What runs when a chat leaves its model or effort open.

use serde::Serialize;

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

/// What a provider's CLI runs at when Mainframe chooses nothing.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct CliDefaults {
    /// `None` when the adapter does not report one.
    pub model: Option<String>,
    /// `None` when the CLI's configuration sets none.
    pub effort: Option<EffortLevel>,
}

/// What a live session knows of its effort; an inner `None` is an effort left to the provider.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SessionEffort {
    /// The model the next turn starts on; `None` when the CLI still has to choose it.
    pub model: Option<String>,
    /// What the provider last accepted; `None` before it accepted anything.
    pub applied: Option<Option<EffortLevel>>,
    /// What the next turn starts at; `None` when no live process holds it.
    pub next: Option<Option<EffortLevel>>,
}

/// Whether a stored model id leaves the choice to the CLI.
#[must_use]
pub fn inherits_model(id: Option<&str>) -> bool {
    matches!(id, None | Some("" | "default"))
}

/// The catalog entry of a concrete model: by id, by what an alias resolves to, or the same
/// model with another context window.
#[must_use]
pub fn find_model<'a>(models: &'a [AdapterModel], id: &str) -> Option<&'a AdapterModel> {
    let base = |id: &str| id.trim_end_matches("[1m]").to_string();
    let named = || models.iter().filter(|m| !inherits_model(Some(&m.id)));
    models
        .iter()
        .find(|m| m.id == id)
        .or_else(|| named().find(|m| m.resolved_model.as_deref() == Some(id)))
        .or_else(|| named().find(|m| base(&m.id) == base(id)))
        .or_else(|| named().find(|m| m.resolved_model.as_deref().map(base) == Some(base(id))))
}

/// The catalog entry a stored model id runs on; `None` when the CLI runs an unlisted `configured`.
#[must_use]
pub fn catalog_model<'a>(
    models: &'a [AdapterModel],
    id: Option<&str>,
    configured: Option<&str>,
) -> Option<&'a AdapterModel> {
    let find = |id: &str| find_model(models, id);
    id.and_then(find).or_else(|| match configured {
        Some(configured) if inherits_model(id) => find(configured),
        _ => models.iter().find(|m| m.is_default == Some(true)),
    })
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
