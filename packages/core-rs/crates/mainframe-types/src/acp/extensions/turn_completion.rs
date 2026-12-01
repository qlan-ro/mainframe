//! Work that outlived its turn and ended (`TurnItemMeta::completes`).
use serde::{Deserialize, Serialize};

/// One piece of work a late result ended, by the call that started it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnCompletion {
    pub call: String,
    pub status: CompletionStatus,
}

/// How work that outlived its turn ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompletionStatus {
    Completed,
    Failed,
    Stopped,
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
