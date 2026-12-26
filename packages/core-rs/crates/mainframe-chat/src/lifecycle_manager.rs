use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use mainframe_adapter_api::AdapterError;
use mainframe_runtime::sync::{FlightClaim, FlightWaiter, SingleFlight};
use mainframe_types::adapter::{SessionOptions, SessionSpawnOptions};
use mainframe_types::chat::{Chat, ChatMessage, ChatStatus, NewChat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use mainframe_types::http_status::{HttpStatus, NotFound, StatusKind};
use mainframe_types::settings::ExecutionMode;
use mainframe_types::time::now_iso8601;
use tracing::{debug, info, warn};

use crate::chat_cwd::chat_cwd;
use crate::chat_manager::ChatShared;
use crate::chat_surface::{self, ChatSurface, ChatSurfaceEvent};
use crate::event_handler::EventHandler;
use crate::no_persistence;
use crate::orchestration_hooks::OrchestrationSlot;
use crate::types::ActiveChat;
use crate::worktree_offer::WorktreeOfferRegistry;

mod adapter_change;
mod close;
mod create;
mod history;
mod interrupt;
pub(crate) use interrupt::StopScope;
mod load_history;
mod release;
mod spawn_prep;
mod title;
mod title_store;
pub use title_store::normalize_title;
mod transcript_ready;

/// True when no chat OTHER than `exclude_chat_id` is still active (neither archived
/// nor replaced by a chat elsewhere) and resolves to the same launch scope (`worktreePath ?? projectPath`).
pub(crate) fn is_last_active_chat_for_scope(
    chats: &[Chat],
    project_path: &str,
    effective_path: &str,
    exclude_chat_id: &str,
) -> bool {
    !chats.iter().any(|c| {
        c.id != exclude_chat_id
            && c.status != ChatStatus::Archived
            && !c.is_replaced()
            && c.directory_override().unwrap_or(project_path) == effective_path
    })
}

use mainframe_types::time::now_ms;

/// Errors surfaced by lifecycle ops (strings cross the wire; copied verbatim).
#[derive(Debug, thiserror::Error)]
pub enum LifecycleError {
    #[error(transparent)]
    Store(#[from] mainframe_types::seam_error::SeamError),
    /// The chat, its project or its adapter is gone.
    #[error(transparent)]
    NotFound(#[from] NotFound),
    /// `load_chat` ran but left no active cell behind.
    #[error("Chat {0} not found after load")]
    NotLoaded(String),
    #[error("Worktree directory does not exist: {0}")]
    WorktreeMissing(String),
    #[error("Project directory does not exist or is not accessible: {0}")]
    ProjectDirMissing(String),
    /// `forkToWorktree` dirty-tree rejection (HTTP 409 upstream).
    #[error("Commit or stash your changes before forking")]
    DirtyWorkingTree,
    /// An archive of the chat, or a removal of its project, is under way.
    #[error("Chat {0} is being archived or removed")]
    Closing(String),
    #[error(transparent)]
    Adapter(#[from] AdapterError),
}

impl HttpStatus for LifecycleError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::Store(_) => StatusKind::Internal,
            Self::NotFound(_) => StatusKind::NotFound,
            Self::WorktreeMissing(_)
            | Self::ProjectDirMissing(_)
            | Self::DirtyWorkingTree
            | Self::Closing(_) => StatusKind::Conflict,
            Self::NotLoaded(_) | Self::Adapter(_) => StatusKind::Internal,
        }
    }
}

mod guards;
use guards::Guards;

pub struct ChatLifecycleManager {
    shared: Arc<ChatShared>,
    /// Builds each spawned session's sink.
    event_handler: Arc<EventHandler>,
    /// Seeded with the worktrees a chat already knows when it activates.
    worktree_offers: Arc<WorktreeOfferRegistry>,
    guards: Arc<Mutex<Guards>>,
    pub(crate) folder_locks: mainframe_runtime::sync::KeyedMutex,
    /// Set post-construction via [`Self::set_chat_surface`] — mirrors
    /// `EventHandler`'s identical `OnceLock` pattern so a manager built with
    /// no surface attached (most unit tests) is a no-op, not a construction
    /// obligation.
    chat_surface: Arc<OnceLock<Arc<dyn ChatSurface>>>,
    titles: title_store::TitleRevisions,
}

impl ChatLifecycleManager {
    pub(crate) fn new(
        shared: Arc<ChatShared>,
        event_handler: Arc<EventHandler>,
        worktree_offers: Arc<WorktreeOfferRegistry>,
    ) -> Self {
        Self {
            shared,
            event_handler,
            worktree_offers,
            guards: Arc::new(Mutex::new(Guards::default())),
            folder_locks: Default::default(),
            chat_surface: Arc::new(OnceLock::new()),
            titles: Default::default(),
        }
    }

    /// First caller wins, matching `EventHandler::set_chat_surface` — a
    /// second call (e.g. a stray double-attach) is a harmless no-op.
    pub fn set_chat_surface(&self, surface: Arc<dyn ChatSurface>) {
        /* expected */
        let _ = self.chat_surface.set(surface); // First attachment wins.
    }

    /// The orchestration hooks every spawn and teardown path consults — the
    /// chat manager's slot, so one attach reaches both spawns and the reads
    /// that show the agent outbox.
    pub fn orchestration(&self) -> &OrchestrationSlot {
        &self.shared.orchestration
    }

    fn get_active(&self, chat_id: &str) -> Option<Arc<Mutex<ActiveChat>>> {
        self.shared
            .active_chats
            .get(chat_id)
            .map(|e| e.value().clone())
    }

    /// Bump `chat_id`'s in-memory "last used" clock to now, if its registry
    /// cell exists; a no-op otherwise. Called on every path that counts as use
    /// (`load_chat` — including its single-flight `Skip` branch, `start_chat`,
    /// send begin/end, history completion, a config read) so an unspawned cell's
    /// idle clock tracks real use; advances the release's activity generation.
    pub(crate) fn touch(&self, chat_id: &str) {
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().last_used_at = now_ms();
            self.shared.messages.lock_recover().note_activity(chat_id);
        }
    }

    fn chat_or_db(&self, chat_id: &str) -> Option<Chat> {
        self.get_active(chat_id)
            .map(|c| c.lock_recover().chat.clone())
            .or_else(|| storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id), None))
    }

    pub async fn resume_chat(&self, chat_id: &str) {
        self.load_chat(chat_id).await;

        let Some(chat) = self.chat_or_db(chat_id) else {
            return;
        };

        if chat.process_state == Some(Some(ProcessState::Working)) {
            let is_yolo = chat.permission_mode == Some(ExecutionMode::Yolo);
            let no_pending = || !self.shared.permissions.lock_recover().has_pending(chat_id);
            if is_yolo || no_pending() {
                self.start_chat(chat_id).await;
            }
        } else {
            self.resume_idle_codex_on_open(chat_id).await;
        }

        self.publish_resume_state(chat_id);
    }

    /// Await any in-flight spawn (config_manager's `startingChats` check).
    pub(crate) async fn await_starting(&self, chat_id: &str) -> bool {
        let n = self.guards.lock_recover().starting.get(chat_id);
        if let Some(n) = n {
            n.wait().await;
            true
        } else {
            false
        }
    }

    /// Wait for any in-flight interrupt to finish (process exit).
    pub(crate) async fn wait_for_interrupt(&self, chat_id: &str) {
        let n = self.guards.lock_recover().interrupting.get(chat_id);
        if let Some(n) = n {
            n.wait().await;
        }
    }

    pub async fn fork_to_worktree(
        &self,
        chat_id: &str,
        _base_branch: &str,
        _branch_name: &str,
    ) -> Result<String, LifecycleError> {
        let source_chat = self
            .chat_or_db(chat_id)
            .ok_or_else(|| NotFound::new("Chat", chat_id))?;
        let project_path = self
            .shared
            .deps
            .chat_project_path(&source_chat)
            .ok_or_else(|| NotFound::unnamed("Project"))?;

        if self.shared.deps.is_working_tree_dirty(&project_path).await {
            return Err(LifecycleError::DirtyWorkingTree);
        }

        let new_chat = self
            .create_chat(
                NewChat {
                    project_id: source_chat.project_id.clone(),
                    adapter_id: source_chat.adapter_id.clone(),
                    model: source_chat.model.clone(),
                    permission_mode: source_chat.permission_mode.map(|m| m.as_str().to_string()),
                    // A fork always creates a durable, project-scoped chat (an
                    // existing caller passing temporary=false, rule 2).
                    temporary: false,
                    automation_run_id: None,
                    scratch_root: None,
                    scratch_path: None,
                    bound_project_path: source_chat.bound_project_path.clone(),
                    input_folders: source_chat.input_folders.clone().unwrap_or_default(),
                    task_key: None,
                },
                None,
                None,
            )
            .await?;
        // The `enableWorktree(newChatId, base, branch)` step is owned by
        // chat_manager (it holds the config_manager); it invokes this via the
        // returned new chat id.
        Ok(new_chat.id)
    }

    /// Only call after ruling out a live process, before using the stored session ID to resume.
    fn mark_context_lost_if_needed(&self, chat_id: &str, chat: &mut Chat) {
        let now = now_iso8601();
        if !no_persistence::take_context_loss(chat, &now) {
            return;
        }
        self.shared.best_effort(
            chat_id,
            self.shared.deps.mark_context_lost(chat_id, &now),
            (),
        );
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().chat = chat.clone();
        }
        self.shared.emit(DaemonEvent::ChatUpdated {
            chat: chat.clone(),
            reason: None,
        });
    }
}

/// Offload/send/history single-flight claims sharing the `Guards` above. A child
/// module so it can see the private `Guards` without widening their visibility.
mod flight_claims;

mod closing;
pub(crate) use closing::StartSlot;

mod session_helpers;
#[cfg(test)]
mod title_logging_tests;

#[cfg(test)]
mod orchestration_tests;

#[cfg(test)]
#[path = "lifecycle_manager_tests.rs"]
mod tests;

#[cfg(test)]
mod start_tests;

#[cfg(test)]
mod storage_tests;
