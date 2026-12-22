//! A chat offered to another member. The conversation and files stay on the owner's worker.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HandoffStatus {
    Pending,
    /// The recipient chose a worker; the source still answers until the move completes.
    Accepted,
    Completed,
    Declined,
    Withdrawn,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffOffer {
    pub id: String,
    pub project_id: String,
    pub owner_id: String,
    pub recipient_id: String,
    /// Names the chat to its own worker without exposing the chat ID.
    pub source_id: String,
    pub title: String,
    pub status: HandoffStatus,
    pub created_at: String,
    pub decided_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewHandoffOffer {
    pub request_id: String,
    pub source_id: String,
    pub recipient_id: String,
    pub title: String,
}
