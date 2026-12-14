//! Session config options (ACP v2 `session-config-options`): the catalog a
//! `session/new` or `session/resume` reply and every `config_option_update`
//! carry, and the `session/set_config_option` request that changes one.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// The `sessionUpdate` tag of a full config snapshot pushed to active peers.
pub const CONFIG_OPTION_UPDATE: &str = "config_option_update";
pub const SET_CONFIG_OPTION_METHOD: &str = "session/set_config_option";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionConfigOption {
    pub config_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(flatten)]
    pub kind: ConfigKind,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ConfigKind {
    #[serde(rename_all = "camelCase")]
    Select {
        current_value: String,
        options: SelectOptions,
    },
    #[serde(rename_all = "camelCase")]
    Boolean { current_value: bool },
}

/// Never mixes values and groups in one list, as the schema requires.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum SelectOptions {
    Grouped(Vec<SelectGroup>),
    Flat(Vec<SelectValue>),
}

impl SelectOptions {
    pub fn values(&self) -> Vec<&SelectValue> {
        match self {
            Self::Flat(values) => values.iter().collect(),
            Self::Grouped(groups) => groups.iter().flat_map(|g| g.options.iter()).collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectValue {
    pub value: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectGroup {
    pub group_id: String,
    pub name: String,
    pub options: Vec<SelectValue>,
}

/// The value half of a `session/set_config_option` request.
#[derive(Debug, Clone, PartialEq)]
pub enum ConfigValue {
    Id(String),
    Boolean(bool),
}

#[derive(Debug, Clone, PartialEq)]
pub struct SetConfigOptionRequest {
    pub session_id: String,
    pub config_id: String,
    pub value: ConfigValue,
}

/// Why a request cannot be read; the text is the `-32602` message.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SetConfigOptionError {
    #[error("session/set_config_option requires params")]
    MissingParams,
    #[error("{0} must be a string")]
    NotAString(&'static str),
    #[error("value does not match type {0}")]
    ValueMismatch(String),
    #[error("unsupported value type {0}")]
    UnsupportedType(String),
}

impl SetConfigOptionRequest {
    pub fn parse(params: Option<&Value>) -> Result<Self, SetConfigOptionError> {
        let params = params.ok_or(SetConfigOptionError::MissingParams)?;
        let text = |key: &'static str| {
            params
                .get(key)
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or(SetConfigOptionError::NotAString(key))
        };
        let (session_id, config_id, kind) = (text("sessionId")?, text("configId")?, text("type")?);
        let value = match (kind.as_str(), params.get("value")) {
            ("id", Some(Value::String(id))) => ConfigValue::Id(id.clone()),
            ("boolean", Some(Value::Bool(on))) => ConfigValue::Boolean(*on),
            ("id" | "boolean", _) => return Err(SetConfigOptionError::ValueMismatch(kind)),
            _ => return Err(SetConfigOptionError::UnsupportedType(kind)),
        };
        Ok(Self {
            session_id,
            config_id,
            value,
        })
    }
}

/// `{ configOptions }`: the `session/set_config_option` result and the
/// `config_option_update` body share it.
pub fn config_options_value(options: &[SessionConfigOption]) -> Value {
    json!({ "configOptions": options })
}

/// The `session/update` params of a `config_option_update`.
pub fn config_option_update_params(session_id: &str, options: &[SessionConfigOption]) -> Value {
    json!({
        "sessionId": session_id,
        "update": { "sessionUpdate": CONFIG_OPTION_UPDATE, "configOptions": options },
    })
}

#[cfg(test)]
#[path = "config_tests.rs"]
mod tests;
