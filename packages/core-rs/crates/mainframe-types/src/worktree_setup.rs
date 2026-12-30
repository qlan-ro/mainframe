//! The commands that run in a new worktree before its session starts.

use serde::{Deserialize, Serialize};

/// Setting category for the commands kept for a folder, by its path.
pub const SETTINGS_CATEGORY: &str = "worktreeCommands";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeSetup {
    pub status: WorktreeSetupStatus,
    /// Milliseconds since the epoch.
    pub started_at: i64,
    /// The end of what the commands printed, each after a `$ ` line of its own.
    pub output: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
}

/// The session's first message waits in both.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WorktreeSetupStatus {
    Running,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeSetupUpdate {
    pub chat_id: String,
    /// `None` once nothing waits for it.
    pub setup: Option<WorktreeSetup>,
}

/// What a person chose for one new worktree. Without a choice it gets what is
/// kept for the project.
#[derive(Debug, Clone, Default)]
pub struct WorktreeChoice {
    pub copy: Option<Vec<String>>,
    pub commands: Option<Vec<String>>,
    /// Someone is there to press Try again, so the message waits after a failure too.
    pub attended: bool,
}
