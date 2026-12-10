//! Public-surface tests for `mainframe-types`: the golden fixtures shared with
//! the TypeScript side, wire shapes no fixture covers, and the helper logic.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::too_many_lines,
    reason = "Test assertions and scenarios"
)]

mod acp_golden;
mod acp_wire;
mod chat_golden;
mod chat_wire;
mod events_wire;
mod golden;
mod labels;
mod settings_wire;
mod wire_shapes;

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// Parses `json` as `T` and asserts it serializes back to the same JSON value.
pub fn round_trip<T: DeserializeOwned + Serialize>(case: &str, json: Value) -> T {
    let parsed: T = serde_json::from_value(json.clone())
        .unwrap_or_else(|e| panic!("{case}: deserialize failed: {e}"));
    assert_eq!(serde_json::to_value(&parsed).unwrap(), json, "{case}");
    parsed
}

/// Byte-exact round trip: also pins key order and which keys are omitted.
pub fn round_trip_str<T: DeserializeOwned + Serialize>(case: &str, json: &str) -> T {
    let parsed: T =
        serde_json::from_str(json).unwrap_or_else(|e| panic!("{case}: deserialize failed: {e}"));
    assert_eq!(serde_json::to_string(&parsed).unwrap(), json, "{case}");
    parsed
}

/// Asserts `json` does not deserialize as `T`.
pub fn rejects<T: DeserializeOwned>(case: &str, json: Value) {
    assert!(serde_json::from_value::<T>(json).is_err(), "{case}");
}
