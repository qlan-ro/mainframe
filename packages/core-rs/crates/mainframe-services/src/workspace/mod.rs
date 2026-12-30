//! Workspace paths, worktrees, and project helpers.

pub use mainframe_git::{WorktreeEntry, parse_worktree_list};
mod branch_delete;
mod branch_ref;
mod changed_copies;
mod commit_log;
mod default_branch;
mod disk_space;
mod git_exclude;
mod ignored;
mod linked_files;
mod removal_hazards;
mod removal_target;
mod safe_remove;
mod setup_commands;
pub mod worktree;
pub use branch_delete::{BranchAt, branch_tip};
pub use branch_ref::is_branch_start_point;
pub use changed_copies::changed_copies;
pub use default_branch::{
    BranchWork, DefaultBranch, LooseCommit, branch_work, default_branch, refresh_default_branch,
};
pub use disk_space::{FolderSpace, folder_space, free_space};
pub use git_exclude::hide_worktree_dir;
pub use ignored::{
    CopyFailure, INCLUDE_FILE, copy_ignored, default_copies, folder_in_repository, ignored_files,
    keep_ignored,
};
pub use linked_files::{
    LinkedFile, files_linked_from_outside, forget_files, keep_files, linked_files, note_worktree,
    noted_worktree, passed_on_from,
};
pub use removal_target::{LinkedWorktree, RemovalIdentity, linked_worktree, removal_identity};
pub use safe_remove::{
    BranchRule, RemovalLoss, WorktreeRemoval, remove_worktree_keeping_work, work_lost_by_removal,
};

pub use setup_commands::{command_lines, keep_commands, kept_commands, suggested_install};
pub use worktree::{
    WorktreeInfo, add_worktree_for_branch, branch_exists, checkout_worktree,
    compute_worktree_parent_links, create_worktree, find_branch_worktree, get_worktrees,
    is_worktree_present, remove_worktree, short_branch,
};

mod scope;
pub use scope::{ScopeError, ScopePath, check_scope_presence, resolve_scope};
