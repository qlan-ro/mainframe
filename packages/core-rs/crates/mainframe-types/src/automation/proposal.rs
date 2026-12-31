//! What an assistant proposes to do with an automation, until the person decides on its card.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationProposalAction {
    Create,
    Change,
    TurnOn,
    TurnOff,
    Delete,
}

impl AutomationProposalAction {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Change => "change",
            Self::TurnOn => "turn_on",
            Self::TurnOff => "turn_off",
            Self::Delete => "delete",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "create" => Self::Create,
            "change" => Self::Change,
            "turn_on" => Self::TurnOn,
            "turn_off" => Self::TurnOff,
            "delete" => Self::Delete,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationProposalStatus {
    Pending,
    Accepted,
    Declined,
    /// A later proposal took its place.
    Withdrawn,
}

impl AutomationProposalStatus {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Accepted => "accepted",
            Self::Declined => "declined",
            Self::Withdrawn => "withdrawn",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "pending" => Self::Pending,
            "accepted" => Self::Accepted,
            "declined" => Self::Declined,
            "withdrawn" => Self::Withdrawn,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationProposal {
    pub id: String,
    pub action: AutomationProposalAction,
    pub automation_id: String,
    pub name: String,
    /// The whole automation a create or change would save, as `POST /api/automations` takes it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<Value>,
    /// What a change starts from, in the same shape.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<Value>,
    pub status: AutomationProposalStatus,
    pub created_at: String,
    /// The automation's `updatedAt` this proposal was made against.
    #[serde(skip)]
    pub base: Option<i64>,
}

/// A run of an assistant's automation that found nothing new.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationQuietRun {
    pub run_id: String,
    pub automation_id: String,
    pub name: String,
    pub at: i64,
}
