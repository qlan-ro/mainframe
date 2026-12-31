//! Automations v2 wire projections (packages/types/src/automation.ts).
//!
//! Only the surface the daemon wire needs lives here: run/interaction
//! summaries (the WS event payloads + REST bodies), the timeline entry,
//! and their status enums. The full definition domain model (steps,
//! triggers, chips) is engine-side in `mainframe-automations`, which
//! re-exports these types so there is a single canonical definition of each
//! wire shape.

use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::Value;

mod proposal;
pub use proposal::{
    AutomationProposal, AutomationProposalAction, AutomationProposalStatus, AutomationQuietRun,
};
mod step_kind;
pub use step_kind::{AutomationStepKind, UnknownStepKind};

/// Run statuses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationRunStatus {
    Running,
    Waiting,
    Succeeded,
    Failed,
    Cancelled,
}

impl AutomationRunStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            AutomationRunStatus::Running => "running",
            AutomationRunStatus::Waiting => "waiting",
            AutomationRunStatus::Succeeded => "succeeded",
            AutomationRunStatus::Failed => "failed",
            AutomationRunStatus::Cancelled => "cancelled",
        }
    }

    /// Terminal runs are immutable.
    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            AutomationRunStatus::Succeeded
                | AutomationRunStatus::Failed
                | AutomationRunStatus::Cancelled
        )
    }
}

impl fmt::Display for AutomationRunStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Checkpoint step statuses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationStepStatus {
    Running,
    Succeeded,
    Failed,
    Waiting,
    Skipped,
}

/// Interaction statuses — no expiry in v2.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationInteractionStatus {
    Pending,
    Answered,
    Cancelled,
}

impl AutomationInteractionStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            AutomationInteractionStatus::Pending => "pending",
            AutomationInteractionStatus::Answered => "answered",
            AutomationInteractionStatus::Cancelled => "cancelled",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationTriggerKind {
    Schedule,
    Event,
    Webhook,
    Manual,
}

/// `automation.completed`'s status field — only real terminal outcomes;
/// cancelled runs never emit a completion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationCompletedStatus {
    Succeeded,
    Failed,
}

/// Ask-me form field types: five types.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationFormFieldType {
    Text,
    Number,
    Choice,
    Multi,
    Textarea,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AutomationShowWhen {
    pub key: String,
    pub equals: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AutomationFormField {
    pub key: String,
    #[serde(rename = "type")]
    pub field_type: AutomationFormFieldType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    /// Tri-state on purpose: an ABSENT
    /// `required` still means required — only an explicit `false` opts out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub required: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_when: Option<AutomationShowWhen>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRunTrigger {
    pub kind: AutomationTriggerKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tokens: Option<Value>,
}

/// Why a run on a schedule did not start when it was due.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationMissReason {
    /// Mainframe was open, but the computer slept.
    Asleep,
    /// Mainframe was not running, or the computer was off.
    Off,
}

/// A run that started after its time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationLateStart {
    pub due_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<AutomationMissReason>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AutomationNewsKind {
    Failed,
    Missed,
    Done,
}

/// What an automation did by itself, until the person opens or dismisses it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationNews {
    pub kind: AutomationNewsKind,
    pub automation_id: String,
    pub automation_name: String,
    pub project_id: Option<String>,
    /// When it started, or was due.
    pub at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    /// The error, or the result in one line.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<AutomationMissReason>,
}

/// A run that waits for the sessions its agent steps started.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationWaitingAgents {
    pub run_id: String,
    pub automation_name: String,
    pub project_id: Option<String>,
    pub chat_ids: Vec<String>,
}

/// Wire projection of a run (TS `AutomationRunSummary`): `finishedAt`/`error`
/// are `T | null` there, so no omit-when-absent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRunSummary {
    pub id: String,
    pub automation_id: String,
    pub status: AutomationRunStatus,
    pub trigger: AutomationRunTrigger,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub late: Option<AutomationLateStart>,
}

/// Wire projection of an interaction (TS `AutomationInteractionSummary`):
/// `resolvedAt` is `number | null` there, so no omit-when-absent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationInteractionSummary {
    pub id: String,
    pub run_id: String,
    pub step_ref: String,
    pub title: String,
    pub fields: Vec<AutomationFormField>,
    pub status: AutomationInteractionStatus,
    pub created_at: i64,
    pub resolved_at: Option<i64>,
}

/// `automation.notification`'s `links` payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationNotificationLinks {
    pub run_id: String,
    pub chat_ids: Vec<String>,
}

/// One `GET /api/automation-runs/:id` timeline entry (TS
/// `AutomationTimelineEntry`): optionals are TS-optional, omitted when
/// absent — except `error`, which is projected as `T | null`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationTimelineEntry {
    pub step_ref: String,
    pub step_id: String,
    pub kind: String,
    pub status: AutomationStepStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_preview: Option<String>,
    pub error: Option<String>,
    /// What a failed action step sent or ran.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sent: Vec<AutomationSentField>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interaction_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<i64>,
}

/// One field of an action step, with the values of that run filled in. Stored credential values
/// are masked before this is made.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationSentField {
    pub key: String,
    pub parts: Vec<AutomationSentPart>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AutomationSentPart {
    Text(String),
    Empty { empty: AutomationMissingValue },
}

/// A value that was not there. `step_id` names where it should have come from, as in a `TokenRef`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationMissingValue {
    pub step_id: String,
    pub name: String,
}
