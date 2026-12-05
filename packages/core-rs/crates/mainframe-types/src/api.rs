//! The canonical daemon HTTP response envelope. The `ok`/`ok_empty`/`fail`
//! constructors live in `mainframe-server/src/respond.rs`; this module holds
//! the wire shapes the golden fixtures are checked against. The untagged
//! unions are told apart by `success`, which each arm checks for its own value.

use serde::de::{Error as _, Unexpected};
use serde::{Deserialize, Deserializer, Serialize};

fn success_true<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
    success_is(deserializer, true)
}

fn success_false<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
    success_is(deserializer, false)
}

fn success_is<'de, D: Deserializer<'de>>(
    deserializer: D,
    expected: bool,
) -> Result<bool, D::Error> {
    let success = bool::deserialize(deserializer)?;
    if success == expected {
        Ok(success)
    } else {
        Err(D::Error::invalid_value(
            Unexpected::Bool(success),
            &if expected { "true" } else { "false" },
        ))
    }
}

/// Successful response carrying a payload.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ApiOk<T> {
    #[serde(deserialize_with = "success_true")]
    pub success: bool,
    pub data: T,
}

/// Successful response with no payload (state-only mutations).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ApiOkEmpty {
    #[serde(deserialize_with = "success_true")]
    pub success: bool,
}

/// Failed response. `error` is a human-readable message.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ApiErr {
    #[serde(deserialize_with = "success_false")]
    pub success: bool,
    pub error: String,
}

/// Canonical daemon HTTP response envelope for routes that return a payload.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ApiResponse<T> {
    Ok(ApiOk<T>),
    Err(ApiErr),
}

/// Envelope for state-only routes that reply via `ok_empty` (no `data`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ApiResponseEmpty {
    Ok(ApiOkEmpty),
    Err(ApiErr),
}

#[cfg(test)]
#[path = "api_tests.rs"]
mod tests;
