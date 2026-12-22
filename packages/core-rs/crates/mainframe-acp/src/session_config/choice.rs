//! A `session/set_config_option` value checked against the options the
//! session advertises right now, then read as the Mainframe change it asks
//! for. An option the session no longer advertises, a value it no longer
//! lists, or a value of the wrong type is refused before anything changes.

use mainframe_types::acp::config::{ConfigKind, ConfigValue, SessionConfigOption};
use mainframe_types::adapter::EffortLevel;
use mainframe_types::settings::ExecutionMode;
use serde::de::DeserializeOwned;
use serde_json::Value;

use super::{PROVIDER_DEFAULT, ids};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConfigFeature {
    Fast,
    Ultracode,
    AdaptiveThinking,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConfigChoice {
    /// `"default"` leaves the model to the provider.
    Model(String),
    /// `None` leaves the effort to the provider.
    Effort(Option<EffortLevel>),
    Feature(ConfigFeature, bool),
    Mode(ExecutionMode),
    Plan(bool),
}

/// Why a value was refused; the text is the `-32602` message.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ChoiceError {
    #[error("unknown configId {0}")]
    UnknownConfig(String),
    #[error("{value} is not a value of {config_id}")]
    NotOffered { config_id: String, value: String },
    #[error("value type does not match {0}")]
    TypeMismatch(String),
    #[error("{0} cannot be set")]
    ReadOnly(String),
}

pub fn resolve_choice(
    options: &[SessionConfigOption],
    config_id: &str,
    value: &ConfigValue,
) -> Result<ConfigChoice, ChoiceError> {
    let option = options
        .iter()
        .find(|option| option.config_id == config_id)
        .ok_or_else(|| ChoiceError::UnknownConfig(config_id.to_string()))?;
    match (&option.kind, value) {
        (ConfigKind::Select { options, .. }, ConfigValue::Id(id)) => {
            if !options.values().iter().any(|v| &v.value == id) {
                return Err(not_offered(config_id, id));
            }
            select_choice(config_id, id)
        }
        (ConfigKind::Boolean { .. }, ConfigValue::Boolean(on)) => boolean_choice(config_id, *on),
        _ => Err(ChoiceError::TypeMismatch(config_id.to_string())),
    }
}

fn not_offered(config_id: &str, value: &str) -> ChoiceError {
    ChoiceError::NotOffered {
        config_id: config_id.to_string(),
        value: value.to_string(),
    }
}

fn select_choice(config_id: &str, id: &str) -> Result<ConfigChoice, ChoiceError> {
    match config_id {
        ids::MODEL => Ok(ConfigChoice::Model(id.to_string())),
        ids::EFFORT if id == PROVIDER_DEFAULT => Ok(ConfigChoice::Effort(None)),
        ids::EFFORT => parse_id(config_id, id).map(|level| ConfigChoice::Effort(Some(level))),
        ids::MODE => parse_id(config_id, id).map(ConfigChoice::Mode),
        _ => Err(ChoiceError::ReadOnly(config_id.to_string())),
    }
}

fn parse_id<T: DeserializeOwned>(config_id: &str, id: &str) -> Result<T, ChoiceError> {
    serde_json::from_value(Value::String(id.to_string())).map_err(|_| not_offered(config_id, id))
}

fn boolean_choice(config_id: &str, on: bool) -> Result<ConfigChoice, ChoiceError> {
    let feature = match config_id {
        ids::PLAN => return Ok(ConfigChoice::Plan(on)),
        ids::FAST => ConfigFeature::Fast,
        ids::ULTRACODE => ConfigFeature::Ultracode,
        ids::ADAPTIVE_THINKING => ConfigFeature::AdaptiveThinking,
        _ => return Err(ChoiceError::ReadOnly(config_id.to_string())),
    };
    Ok(ConfigChoice::Feature(feature, on))
}
