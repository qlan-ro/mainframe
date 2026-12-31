//! SQLite store in `mainframe.db` — the
//! three contract tables plus `automation_webhook_state`; engine state is
//! otherwise derived, never cached in extra tables (locked decision:
//! scheduler state derived).

pub mod automation_store;
mod checkpoint_mutation;
pub(crate) use checkpoint_mutation::StepTransition;
pub mod db;
pub mod interaction_store;
mod run_reports;
pub(crate) mod run_rows;
pub mod run_store;
pub mod webhook_state;

pub use automation_store::AutomationStore;
pub use db::AutomationDb;
pub use interaction_store::InteractionStore;
pub use run_store::RunStore;
pub use webhook_state::WebhookStateStore;

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::domain::{AutomationDefinition, AutomationFormField, AutomationScope};
use crate::error::StoreError;

// Statuses/kinds are the canonical wire enums in `mainframe-types`;
// the engine keeps its own local names via aliases.
use mainframe_types::automation::AutomationSentField;
pub use mainframe_types::automation::{
    AutomationInteractionStatus as InteractionStatus, AutomationLateStart,
    AutomationMissReason as MissReason, AutomationRunStatus as RunStatus,
    AutomationStepKind as StepKind, AutomationStepStatus as StepStatus,
    AutomationTriggerKind as RunTriggerKind,
};

/// The statuses `RunStore::finalize` may set (a run never re-enters
/// `running|waiting` once finalized).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TerminalStatus {
    Succeeded,
    Failed,
    Cancelled,
}

impl TerminalStatus {
    pub fn run_status(self) -> RunStatus {
        match self {
            TerminalStatus::Succeeded => RunStatus::Succeeded,
            TerminalStatus::Failed => RunStatus::Failed,
            TerminalStatus::Cancelled => RunStatus::Cancelled,
        }
    }
}

/// The firing context frozen into the checkpoint at run start.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunTriggerContext {
    pub kind: RunTriggerKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trigger_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scheduled_for: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub late: Option<AutomationLateStart>,
    /// The automations whose completions led to this run, oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub chain: Vec<String>,
}

impl RunTriggerContext {
    pub fn manual() -> Self {
        Self {
            kind: RunTriggerKind::Manual,
            trigger_id: None,
            scheduled_for: None,
            payload: None,
            late: None,
            chain: Vec::new(),
        }
    }
}

/// One `stepRef` entry. The stored shape writes
/// `outputs`/`error`/`startedAt`/`finishedAt` as explicit `null`, so those
/// carry no `skip_serializing_if`; `chatId`/`interactionId` are optional and
/// omitted when absent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointStep {
    pub step_id: String,
    pub kind: StepKind,
    pub status: StepStatus,
    #[serde(default)]
    pub outputs: Option<serde_json::Map<String, Value>>,
    #[serde(default)]
    pub error: Option<String>,
    /// What a failed action sent, with stored credential values masked.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sent: Vec<AutomationSentField>,
    /// `outputs` with stored credential values masked, when they hold one. Later steps still read
    /// `outputs`, until the run is over and this takes their place.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub masked_outputs: Option<serde_json::Map<String, Value>>,
    #[serde(default)]
    pub started_at: Option<i64>,
    #[serde(default)]
    pub finished_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interaction_id: Option<String>,
    /// This entry's own deadline: only a `waiting` entry carries
    /// one. `AutomationCheckpoint::wake_at` stays the min across every
    /// waiting entry — the sweep's cheap pre-filter — so N concurrent parks
    /// each keep an independent deadline instead of the last write winning.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wake_at: Option<i64>,
}

impl CheckpointStep {
    /// The outputs as a person may see them.
    pub fn shown_outputs(&self) -> Option<&serde_json::Map<String, Value>> {
        self.masked_outputs.as_ref().or(self.outputs.as_ref())
    }
}

/// Canonical checkpoint. `definition` is the FROZEN snapshot
/// at run start — `advance()` re-walks this, never the live `automations`
/// row, so mid-run edits cannot shift stepRefs.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationCheckpoint {
    pub definition: AutomationDefinition,
    pub trigger: RunTriggerContext,
    pub steps: BTreeMap<String, CheckpointStep>,
    #[serde(default)]
    pub wake_at: Option<i64>,
    #[serde(default)]
    pub error: Option<String>,
}

impl AutomationCheckpoint {
    pub fn new(definition: AutomationDefinition, trigger: RunTriggerContext) -> Self {
        Self {
            definition,
            trigger,
            steps: BTreeMap::new(),
            wake_at: None,
            error: None,
        }
    }

    /// Deduped chatIds off every ask_agent entry seen so far — notification
    /// links from checkpoint agent steps.
    pub(crate) fn agent_chat_ids(&self) -> Vec<String> {
        let mut chat_ids = Vec::new();
        for entry in self.steps.values() {
            if entry.kind == StepKind::AskAgent
                && let Some(chat_id) = &entry.chat_id
                && !chat_ids.contains(chat_id)
            {
                chat_ids.push(chat_id.clone());
            }
        }
        chat_ids
    }
}

/// A run whose checkpoint has ANY step `waiting` reports `waiting`
/// regardless of `wakeAt` (ask_me waits carry a null wakeAt by design).
pub(crate) fn derive_run_status(checkpoint: &AutomationCheckpoint) -> RunStatus {
    if checkpoint.wake_at.is_some() {
        return RunStatus::Waiting;
    }
    let has_waiting_step = checkpoint
        .steps
        .values()
        .any(|step| step.status == StepStatus::Waiting);
    if has_waiting_step {
        RunStatus::Waiting
    } else {
        RunStatus::Running
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct AutomationRecord {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub scope: AutomationScope,
    pub project_id: Option<String>,
    pub enabled: bool,
    pub definition: AutomationDefinition,
    pub created_at: i64,
    pub updated_at: i64,
    /// The latest time on its schedule that passed without a run.
    pub missed: Option<MissedRun>,
    /// Up to when the person has seen what it did.
    pub news_seen_at: i64,
    /// The assistant that gets the results, by its `project_bots` id.
    pub reports_to: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MissedRun {
    pub due_at: i64,
    pub reason: Option<MissReason>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RunRecord {
    pub id: String,
    pub automation_id: String,
    pub status: RunStatus,
    pub checkpoint: AutomationCheckpoint,
    pub started_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct InteractionRecord {
    pub id: String,
    pub run_id: String,
    pub step_ref: String,
    pub title: String,
    pub fields: Vec<AutomationFormField>,
    pub status: InteractionStatus,
    pub created_at: i64,
    pub resolved_at: Option<i64>,
}

/// Parses a TEXT column holding a serde `snake_case` enum value.
pub(crate) fn parse_db_enum<T: serde::de::DeserializeOwned>(
    raw: &str,
    what: &'static str,
    id: &str,
) -> Result<T, StoreError> {
    serde_json::from_value(Value::String(raw.to_string())).map_err(|source| StoreError::Corrupt {
        what,
        id: id.to_string(),
        source,
    })
}

pub(crate) fn epoch_ms_now() -> i64 {
    mainframe_types::time::now_ms()
}

mod columns;

#[cfg(test)]
mod automation_store_tests;

#[cfg(test)]
mod db_tests;

#[cfg(test)]
mod interaction_store_tests;

#[cfg(test)]
mod run_status_tests;

#[cfg(test)]
mod run_store_tests;

#[cfg(test)]
mod test_support;

#[cfg(test)]
mod webhook_state_tests;
