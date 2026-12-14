//! Effort names as providers send them, before they reach Mainframe's closed `EffortLevel`.

use mainframe_types::adapter::EffortLevel;
use serde::Deserialize;
use serde_json::Value;

/// An effort name from a provider. A name Mainframe does not know stays text, so one new
/// value cannot fail the payload around it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(from = "String")]
pub enum ProviderEffort {
    Known(EffortLevel),
    Unknown(String),
}

impl From<String> for ProviderEffort {
    fn from(name: String) -> Self {
        match EffortLevel::deserialize(Value::String(name.clone())) {
            Ok(level) => Self::Known(level),
            Err(_) => Self::Unknown(name),
        }
    }
}

impl From<&str> for ProviderEffort {
    fn from(name: &str) -> Self {
        name.to_owned().into()
    }
}

/// A model's supported and default efforts without the names Mainframe does not know,
/// warning once for each such name.
pub fn known_efforts<'a>(
    provider: &str,
    model: &str,
    supported: impl IntoIterator<Item = &'a ProviderEffort>,
    default: Option<&'a ProviderEffort>,
) -> (Vec<EffortLevel>, Option<EffortLevel>) {
    let mut unknown: Vec<&str> = Vec::new();
    let mut known = |effort: &'a ProviderEffort| match effort {
        ProviderEffort::Known(level) => Some(*level),
        ProviderEffort::Unknown(name) => {
            if !unknown.contains(&name.as_str()) {
                unknown.push(name);
            }
            None
        }
    };
    let supported = supported.into_iter().filter_map(&mut known).collect();
    let default = default.and_then(&mut known);
    for effort in unknown {
        tracing::warn!(
            provider,
            model,
            effort,
            reason = "unknown_effort",
            "skipping an effort Mainframe does not know"
        );
    }
    (supported, default)
}
