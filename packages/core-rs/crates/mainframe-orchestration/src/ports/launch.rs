//! What a new chat is created with, and where it runs.

use mainframe_types::adapter::EffortLevel;
use mainframe_types::settings::ExecutionMode;

/// The project folders a chat was given: the one it works in, and the additional ones.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatFolders {
    pub primary: String,
    pub inputs: Vec<String>,
}

/// Where a new chat runs. `folders` are the caller's; `None` takes the project's first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LaunchWorkspace {
    ProjectRoot,
    /// Share an existing directory (the caller's worktree, or its folder).
    Shared {
        worktree_path: Option<String>,
        branch_name: Option<String>,
        folders: Option<ChatFolders>,
    },
    /// Share the directory of a caller that has no project.
    SharedScratch {
        scratch_path: String,
    },
    NewWorktree {
        base_branch: String,
        branch_name: String,
        folders: Option<ChatFolders>,
    },
    ExistingWorktree {
        worktree_path: String,
        folders: Option<ChatFolders>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct LaunchRequest {
    pub project_id: String,
    pub adapter_id: String,
    pub model: Option<String>,
    pub effort: Option<EffortLevel>,
    pub fast: Option<bool>,
    pub permission_mode: ExecutionMode,
    pub plan_mode: bool,
    pub title: Option<String>,
    pub workspace: LaunchWorkspace,
    pub created_by_chat_id: String,
    /// `Some` for a delegated child: the parent it nests under.
    pub parent_chat_id: Option<String>,
}
