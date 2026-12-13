//! `elicitation/create` in form mode, the only mode the daemon sends, and
//! the client's answer. The requested schema stays a JSON value: the daemon
//! builds it from a question list or passes a provider's own through.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::session::SessionId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ElicitationMode {
    Form,
}

/// A session-scoped form elicitation (schema `CreateElicitationRequest`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormElicitationRequest {
    pub mode: ElicitationMode,
    pub session_id: SessionId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    pub message: String,
    pub requested_schema: Value,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// What the user did with the form. An action this vocabulary does not know
/// is handled as `Cancel`, as the spec asks of an agent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ElicitationAction {
    Accept {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        content: Option<Map<String, Value>>,
    },
    Decline,
    #[serde(other)]
    Cancel,
}

/// The client's answer to `elicitation/create` (schema `CreateElicitationResponse`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CreateElicitationResponse {
    #[serde(flatten)]
    pub action: ElicitationAction,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn answers_parse_by_action_and_an_unknown_action_is_a_cancel() {
        for (wire, action) in [
            (
                json!({"action": "accept", "content": {"q0": "Red"}}),
                ElicitationAction::Accept {
                    content: Some(json!({"q0": "Red"}).as_object().cloned().unwrap()),
                },
            ),
            (
                json!({"action": "accept"}),
                ElicitationAction::Accept { content: None },
            ),
            (json!({"action": "decline"}), ElicitationAction::Decline),
            (json!({"action": "cancel"}), ElicitationAction::Cancel),
            (
                json!({"action": "_vendor/later"}),
                ElicitationAction::Cancel,
            ),
        ] {
            let parsed: CreateElicitationResponse = serde_json::from_value(wire.clone()).unwrap();
            assert_eq!(parsed.action, action, "{wire}");
        }
    }
}
