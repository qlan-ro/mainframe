use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomCommand {
    /// Command name without the leading slash.
    pub name: String,
    /// Short description shown in the popover.
    pub description: String,
    /// Origin: adapter id (e.g. 'claude') or 'mainframe'.
    pub source: String,
    /// Mainframe commands only — prompt sent to the model.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt_template: Option<String>,
}

/// A slash command a provider's runtime advertises for a session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProviderCommand {
    pub name: String,
    pub description: String,
    /// What to type after the name, when the command takes input.
    pub hint: Option<String>,
}
