//! Automations an assistant lists and proposes to change. A proposal only waits for the person's
//! decision on its card.

use mainframe_types::BoxFuture;
use mainframe_types::automation::AutomationProposalAction;
use serde::Serialize;
use serde_json::Value;

use crate::errors::PortError;

/// What `automation_propose` asks for. The chat comes from the caller's credential, never from the
/// model.
#[derive(Debug, Clone, PartialEq)]
pub struct AutomationRequest {
    pub chat_id: String,
    pub action: AutomationProposalAction,
    pub automation_id: Option<String>,
    pub project_id: Option<String>,
    pub name: Option<String>,
    pub prompt: Option<String>,
    pub schedule: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProposedAutomation {
    pub id: String,
    pub name: String,
}

/// An automation as `automation_list` shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationView {
    pub automation_id: String,
    pub name: String,
    pub project_id: Option<String>,
    pub enabled: bool,
    pub next_run_at: Option<String>,
    /// What starts it, as the automation stores it.
    pub triggers: Value,
    /// The question it asks. Absent when it does more than ask one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
}

/// A refusal is [`PortError::Public`], so the model can tell the person.
pub trait AssistantAutomations: Send + Sync {
    fn list<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Vec<AutomationView>, PortError>>;

    fn propose(
        &self,
        request: AutomationRequest,
    ) -> BoxFuture<'_, Result<ProposedAutomation, PortError>>;
}
