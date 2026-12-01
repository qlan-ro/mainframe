//! Work that outlived its turn and ended (`TurnItemMeta::completes`).
use serde::{Deserialize, Serialize};

/// One piece of work a late result ended, by the call that started it.
///
/// `kind` and `label` say what the work was as its launch named it, so a turn
/// the end woke can name it before (or without) its launching call loading.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnCompletion {
    pub call: String,
    pub status: CompletionStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<CompletionKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

impl TurnCompletion {
    /// An end that says only which call's work ended and how.
    pub fn new(call: impl Into<String>, status: CompletionStatus) -> Self {
        Self {
            call: call.into(),
            status,
            kind: None,
            label: None,
        }
    }
}

/// How work that outlived its turn ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompletionStatus {
    Completed,
    Failed,
    Stopped,
}

/// What the work was: an agent's (a sub-agent, a delegated task, a workflow)
/// or a background command's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompletionKind {
    Agent,
    Command,
}

impl CompletionStatus {
    /// From a provider's or a delivery's status word; `None` for one that is not an end.
    pub fn parse(word: &str) -> Option<Self> {
        match word {
            "completed" | "success" | "done" => Some(Self::Completed),
            "failed" | "error" => Some(Self::Failed),
            "stopped" | "cancelled" | "canceled" | "killed" | "interrupted" => Some(Self::Stopped),
            _ => None,
        }
    }
}
