use serde::{Deserialize, Serialize};

/// Per-language LSP availability status for a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LspLanguageStatus {
    pub id: String,
    pub installed: bool,
    pub active: bool,
}
