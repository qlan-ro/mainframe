//! Context compaction entities (`compaction_update`, `compaction_summary_chunk`)
//! and live-only `notice` events on `session/update`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::content::ContentBlock;
use super::patch;

/// An open string enum: the four ACP statuses, or a custom (`_`-prefixed) or
/// future value kept verbatim.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum CompactionStatus {
    InProgress,
    Completed,
    Failed,
    Cancelled,
    Other(String),
}

impl From<String> for CompactionStatus {
    fn from(value: String) -> Self {
        match value.as_str() {
            "in_progress" => Self::InProgress,
            "completed" => Self::Completed,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            _ => Self::Other(value),
        }
    }
}

impl From<CompactionStatus> for String {
    fn from(value: CompactionStatus) -> Self {
        match value {
            CompactionStatus::InProgress => "in_progress".into(),
            CompactionStatus::Completed => "completed".into(),
            CompactionStatus::Failed => "failed".into(),
            CompactionStatus::Cancelled => "cancelled".into(),
            CompactionStatus::Other(other) => other,
        }
    }
}

/// Creates or patches one compaction. Every field but `compaction_id` is a
/// patch: omitted leaves it unchanged and `null` clears it (`status: null`
/// resets to `in_progress`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionUpdate {
    pub compaction_id: String,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub status: Option<Option<CompactionStatus>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub summary: Option<Option<Vec<ContentBlock>>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub error: Option<Option<String>>,
    #[serde(
        default,
        skip_serializing_if = "patch::is_absent",
        with = "patch",
        rename = "_meta"
    )]
    pub meta: Option<Option<Value>>,
}

/// One block appended to a compaction's retained summary. Its `_meta` belongs
/// to the chunk and patches nothing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionSummaryChunk {
    pub compaction_id: String,
    pub content: ContentBlock,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// An open string enum, like [`CompactionStatus`]: severity is a presentation hint only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum NoticeSeverity {
    Info,
    Warning,
    Error,
    Other(String),
}

impl From<String> for NoticeSeverity {
    fn from(value: String) -> Self {
        match value.as_str() {
            "info" => Self::Info,
            "warning" => Self::Warning,
            "error" => Self::Error,
            _ => Self::Other(value),
        }
    }
}

impl From<NoticeSeverity> for String {
    fn from(value: NoticeSeverity) -> Self {
        match value {
            NoticeSeverity::Info => "info".into(),
            NoticeSeverity::Warning => "warning".into(),
            NoticeSeverity::Error => "error".into(),
            NoticeSeverity::Other(other) => other,
        }
    }
}

/// A live, fire-and-forget notice. It is never history: the daemon does not
/// replay it, and it must not carry anything a client needs to act on.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    pub severity: NoticeSeverity,
    /// Non-empty plain text that stands alone.
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

impl Notice {
    pub fn new(severity: NoticeSeverity, title: impl Into<String>) -> Self {
        Self {
            severity,
            title: title.into(),
            description: None,
            meta: None,
        }
    }

    pub fn with_description(mut self, description: impl Into<String>) -> Self {
        self.description = Some(description.into());
        self
    }
}

#[cfg(test)]
#[path = "update_events_tests.rs"]
mod tests;
