//! Mainframe extension data for `session/new` and `session/list`: what a
//! Mainframe-aware client adds to choose a chat's home beyond the standard
//! `cwd`, and what a listed session reports about its own.

use serde::{Deserialize, Serialize};

/// `capabilities.session._meta["_mainframe.dev"]` in the `initialize`
/// response: the directory a `session/new` that opts into a non-project chat
/// names as its `cwd`. The chat then runs in a fresh directory below it,
/// reported as [`SessionSetupMeta::cwd`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionCapabilitiesMeta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scratch_root: Option<String>,
}

/// `session/new`'s `_meta["_mainframe.dev"]`. Every field is optional: a
/// plain ACP client sends none and gets a chat in the one registered project
/// whose root is its `cwd`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewSessionMeta {
    /// Picks one of several projects registered at `cwd`; `cwd` must still
    /// be that project's root, one of its linked folders, or `worktree_path`
    /// when one is given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// A non-project chat: `cwd` must be the advertised scratch root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub no_project: Option<bool>,
    /// An existing worktree of `project_id`, paired with its `branch_name`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_name: Option<String>,
    /// The linked folder of `project_id` that `worktree_path` belongs to;
    /// without a worktree, `cwd` names the folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bound_project_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub temporary: Option<bool>,
    /// Further linked folders of `project_id` the session reads alongside
    /// `cwd`, or alongside `bound_project_path` when it has a worktree.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub input_folders: Vec<String>,
    /// The task the session is for (`crate::task_key`). The chat keeps it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_key: Option<String>,
    /// Names the request, so sending it again returns the session it made.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
}

/// `_meta["_mainframe.dev"]` on a `session/new` response and on each
/// `session/list` entry: the chat's project, and for a non-project chat the
/// directory it actually runs in.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSetupMeta {
    pub project_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
}
