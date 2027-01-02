use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use crate::config_transcripts::RelocateError;
use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_services::settings::read_setting;
use mainframe_services::workspace::worktree::WorktreeError;
use mainframe_services::workspace::{
    branch_exists, checkout_worktree, create_worktree, find_branch_worktree,
};
use mainframe_types::adapter::model_endpoint;
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::http_status::{HttpStatus, NotFound, StatusKind};
use mainframe_types::settings::{ExecutionMode, GeneralConfig};
use tracing::warn;

use crate::config_respawn_guard::{canonical_model, model_changed, respawn_refusal};
use crate::config_transcripts::{ActiveSession, relocate_transcripts};
use crate::types::ActiveChat;

/// User-facing message when a chat's transcripts could not be moved into its
/// worktree; the chat keeps running on its previous binding.
const TRANSCRIPT_MOVE_FAILED: &str = "Moving the session's history into the worktree failed. The session stays in its previous folder; some history files may have moved.";

use mainframe_runtime::sync::KeyedMutex;

/// Errors surfaced by config changes. The message strings cross the wire:
/// routes return them as the error text.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("Internal server error")]
    Store(#[from] mainframe_types::seam_error::SeamError),
    #[error(transparent)]
    NotFound(#[from] NotFound),
    /// The chat's state refuses the change; the text says why and what to do
    /// instead.
    #[error("{0}")]
    Refused(String),
    /// Rebinding stops and restarts the CLI, which would cut a turn off mid-answer.
    #[error(
        "Finish or stop the current response and answer any open request before switching worktrees"
    )]
    ChatBusy,
    /// The restart would also end what the session runs in the background.
    #[error(
        "This session still runs background agents or commands, and switching worktrees would end them. Wait for them to finish or stop them, then switch"
    )]
    BackgroundWork,
    /// `git worktree add` failed (a taken branch name, a bad base).
    #[error(transparent)]
    Worktree(#[from] WorktreeError),
    /// The chat's transcripts could not follow it into the worktree; the chat
    /// keeps running on its previous binding.
    #[error("{TRANSCRIPT_MOVE_FAILED}")]
    TranscriptMoveFailed(#[source] RelocateError),
    #[error(
        "The worktree was created at {worktree_path}, but moving the session's history failed. The session stays in its previous folder; some history files may have moved."
    )]
    WorktreeCreated {
        worktree_path: String,
        #[source]
        source: RelocateError,
    },
    #[error(transparent)]
    Adapter(#[from] AdapterError),
}

impl HttpStatus for ConfigError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::Store(_) => StatusKind::Internal,
            Self::NotFound(_) => StatusKind::NotFound,
            Self::Refused(_) | Self::Worktree(WorktreeError::Git(_)) => StatusKind::BadRequest,
            Self::ChatBusy | Self::BackgroundWork => StatusKind::Conflict,
            Self::Worktree(WorktreeError::Io(_))
            | Self::TranscriptMoveFailed(_)
            | Self::WorktreeCreated { .. }
            | Self::Adapter(_) => StatusKind::Internal,
        }
    }
}

/// The chat's current effective directory: its worktree when bound, else the project root.
fn effective_dir<'a>(current_worktree: Option<&'a str>, project_path: &'a str) -> &'a str {
    current_worktree.unwrap_or(project_path)
}

struct LiveChanges {
    model: Option<String>,
    permission_mode: Option<ExecutionMode>,
    plan_mode: Option<bool>,
}

/// A live chat's move onto a worktree, for `rebind_live_session`.
struct LiveRebind<'a> {
    /// The directory the chat's transcripts are keyed by now.
    old_dir: &'a str,
    active: ActiveSession<'a>,
    worktree_path: String,
    branch_name: Option<String>,
    base_branch: Option<String>,
}

#[derive(Default)]
pub struct ConfigUpdate {
    pub adapter_id: Option<String>,
    pub model: Option<String>,
    pub permission_mode: Option<ExecutionMode>,
    pub plan_mode: Option<bool>,
}

pub struct ChatConfigManager {
    shared: Arc<crate::chat_manager::ChatShared>,
    lifecycle: Arc<crate::lifecycle_manager::ChatLifecycleManager>,
    worktree_offers: Arc<crate::worktree_offer::WorktreeOfferRegistry>,
    changes: KeyedMutex,
}

mod enable;
mod live;
mod rebind;
mod update;
mod worktree;

pub use enable::NewWorktree;

#[cfg(test)]
#[path = "config_manager_tests.rs"]
mod tests;
