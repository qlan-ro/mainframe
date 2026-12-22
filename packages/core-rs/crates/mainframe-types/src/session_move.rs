//! Moving a chat to another worker or person: the limit both sides keep, and
//! the request an agent makes for its own chat. Only the owner confirms one.

use serde::{Deserialize, Serialize};

/// The largest set of Git changes a move may carry.
pub const MAX_MOVE_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_MOVE_REASON_CHARS: usize = 500;
pub const MAX_MOVE_NEXT_STEP_CHARS: usize = 2_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MoveTargetKind {
    Worker,
    Member,
}

/// A destination as the agent named it. The desktop resolves the name, since
/// the daemon knows neither the owner's other workers nor the members.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct MoveTarget {
    pub kind: MoveTargetKind,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MoveRequestStatus {
    Pending,
    /// A newer message in the chat overtook it.
    Withdrawn,
    /// The owner chose Not now.
    Declined,
    Accepted,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewMoveRequest {
    pub target: Option<MoveTarget>,
    pub reason: String,
    pub next_step: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveRequest {
    pub id: String,
    pub chat_id: String,
    pub target: Option<MoveTarget>,
    pub reason: String,
    /// What the agent does first once its chat runs on another of the owner's workers.
    pub next_step: Option<String>,
    pub status: MoveRequestStatus,
    pub created_at: String,
    pub decided_at: Option<String>,
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    #[test]
    fn move_contracts_match_the_fixture_the_clients_parse() {
        let fixture: Value =
            serde_json::from_str(include_str!("../tests/fixtures/moves/session-move.json"))
                .unwrap();
        for request in fixture["requests"].as_array().unwrap() {
            let parsed: MoveRequest = serde_json::from_value(request.clone()).unwrap();
            assert_eq!(&serde_json::to_value(parsed).unwrap(), request);
        }
        assert_eq!(
            fixture["limits"],
            json!({
                "bytes": MAX_MOVE_BYTES,
                "reasonChars": MAX_MOVE_REASON_CHARS,
                "nextStepChars": MAX_MOVE_NEXT_STEP_CHARS
            })
        );
    }
}
