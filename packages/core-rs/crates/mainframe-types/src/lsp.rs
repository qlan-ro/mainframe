use serde::{Deserialize, Serialize};

/// Configuration for an LSP server binary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LspServerConfig {
    /// Language identifier: 'typescript', 'python', 'java'.
    pub id: String,
    /// File extensions this server handles: ['.ts', '.tsx', '.js', '.jsx'].
    pub languages: Vec<String>,
    /// Server binary command or resolved path.
    pub command: String,
    /// CLI arguments: ['--stdio'].
    pub args: Vec<String>,
    /// Whether the server is bundled with mainframe-core.
    pub bundled: bool,
}

/// Per-language LSP availability status for a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LspLanguageStatus {
    pub id: String,
    pub installed: bool,
    pub active: bool,
}
