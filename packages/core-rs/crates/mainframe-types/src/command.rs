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
