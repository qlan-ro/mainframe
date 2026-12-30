//! Session startup and spawn preparation.
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use mainframe_types::chat::Chat;
use mainframe_types::events::DaemonEvent;
use mainframe_types::http_status::NotFound;
use tracing::warn;

use crate::chat_cwd::chat_cwd;
use crate::no_persistence;
use crate::types::ActiveChat;

use super::{ChatLifecycleManager, LifecycleError};

/// The per-spawn cwd + persistence decision.
pub(super) struct SpawnPlan {
    pub(super) cwd: String,
    pub(super) no_persistence: bool,
}

impl ChatLifecycleManager {
    /// A start refused because the chat is being archived or removed reports nothing.
    pub async fn start_chat(&self, chat_id: &str) {
        match self.start_chat_result(chat_id).await {
            Ok(()) | Err(LifecycleError::Closing(_)) => {}
            Err(error) => self.emit_start_error(chat_id, &error),
        }
    }

    pub(crate) async fn start_chat_result(&self, chat_id: &str) -> Result<(), LifecycleError> {
        self.start_chat_with_mode(chat_id, false).await
    }

    pub(crate) async fn resume_idle_codex_on_open(&self, chat_id: &str) {
        if self.can_resume_codex_on_open(chat_id)
            && let Err(error) = self.start_chat_with_mode(chat_id, true).await
        {
            self.emit_start_error(chat_id, &error);
        }
    }

    fn can_resume_codex_on_open(&self, chat_id: &str) -> bool {
        self.chat_or_db(chat_id).is_some_and(|chat| {
            chat.adapter_id == "codex"
                && chat.status == mainframe_types::chat::ChatStatus::Active
                && chat.process_state != Some(Some(mainframe_types::chat::ProcessState::Working))
                && chat.vendor_session_id.is_some()
                && !chat.vendor_session_ephemeral
                && chat.transcript_missing != Some(true)
        }) && !self.shared.permissions.lock_recover().has_pending(chat_id)
    }

    async fn start_chat_with_mode(
        &self,
        chat_id: &str,
        opening: bool,
    ) -> Result<(), LifecycleError> {
        if self.is_closing(chat_id) {
            return Err(LifecycleError::Closing(chat_id.to_owned()));
        }
        // See `load_chat`'s matching wait: a start racing an offload must not
        // read the registry mid-teardown.
        self.await_offload(chat_id).await;
        // A start is a use, whether or not it ends up spawning.
        self.touch(chat_id);
        let notify = loop {
            if let Some(cell) = self.get_active(chat_id) {
                let (spawned, process) = {
                    let guard = cell.lock_recover();
                    let spawned = guard.session.as_ref().is_some_and(|s| s.is_spawned());
                    let process = guard.session.as_ref().and_then(|s| s.get_process_info());
                    (spawned, process)
                };
                if spawned {
                    if !opening && let Some(process) = process {
                        self.shared.emit(DaemonEvent::ProcessStarted {
                            chat_id: chat_id.to_string(),
                            process,
                        });
                    }
                    return Ok(());
                }
            }
            match self.claim_start(chat_id).await {
                super::StartSlot::Claimed(claim) => break claim,
                super::StartSlot::Joined => {}
                super::StartSlot::Closing => {
                    return Err(LifecycleError::Closing(chat_id.to_owned()));
                }
            }
        };
        if opening && !self.can_resume_codex_on_open(chat_id) {
            return Ok(());
        }
        let result = self.do_start_chat(chat_id, opening).await;
        drop(notify);
        result.inspect_err(|error| warn!(?error, chat_id, "startChat failed"))
    }

    pub(super) async fn spawn_and_announce(
        &self,
        chat_id: &str,
        session: Arc<dyn mainframe_adapter_api::AdapterSession>,
        options: mainframe_types::adapter::SessionSpawnOptions,
        sink: Arc<dyn mainframe_adapter_api::SessionSink>,
        opening: bool,
    ) -> Result<(), LifecycleError> {
        let process = if opening {
            session.spawn_on_open(options, sink).await?
        } else {
            session.spawn(Some(options), Some(sink)).await?
        };
        self.announce_spawn(chat_id, process);
        Ok(())
    }

    pub(crate) fn emit_start_error(&self, chat_id: &str, error: &LifecycleError) {
        self.start_failures
            .insert(chat_id.to_string(), error.to_string());
        self.shared.emit(DaemonEvent::Error {
            chat_id: Some(chat_id.to_string()),
            error: error.to_string(),
        });
    }

    pub(crate) fn take_start_failure(&self, chat_id: &str) -> Option<String> {
        self.start_failures.remove(chat_id).map(|(_, error)| error)
    }

    /// Resolves `chat`'s effective spawn cwd (a non-project chat's scratch
    /// directory is ensured to exist, created lazily on first use and
    /// recreated if deleted since) and the no-persistence decision.
    pub(super) async fn resolve_spawn_plan(
        &self,
        chat: &Chat,
        project_path: Option<String>,
    ) -> Result<SpawnPlan, LifecycleError> {
        let cwd = chat_cwd(chat, project_path)
            .ok_or_else(|| NotFound::new("Project", chat.project_id.clone()))?;
        // A chat's scratch directory is ensured to exist just below. A fork
        // released from its project has none and still runs in the folder it had.
        if chat.worktree_path.is_none() && chat.scratch_path.is_none() {
            if chat.bound_project_path.is_some() {
                if !mainframe_services::workspace::worktree::is_directory_present_async(&cwd).await
                {
                    return Err(mainframe_adapter_api::AdapterError::ProjectDirMissing(cwd).into());
                }
            } else if !self.shared.deps.path_exists(&cwd) {
                return Err(LifecycleError::ProjectDirMissing(cwd));
            }
        }
        if let Some(error) = crate::chat_cwd::missing_inputs_error(chat) {
            return Err(error.into());
        }
        if let Some(scratch) = chat.scratch_path.clone() {
            self.shared.deps.ensure_dir(&scratch).await;
        }
        let no_persistence = no_persistence::no_persistence_for_spawn(
            chat.temporary,
            self.shared
                .deps
                .adapter_supports_no_persistence(&chat.adapter_id),
        );
        Ok(SpawnPlan {
            cwd,
            no_persistence,
        })
    }

    /// Persists the no-persistence flag and mirrors it into the active cell before
    /// the spawn, so `on_init`'s stored provider id lands with the right ephemeral
    /// flag already in place.
    pub(super) fn apply_no_persistence_flag(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        no_persistence: bool,
    ) {
        storage_event!(
            self.shared, Some(chat_id);
            self.shared.deps.chats_update(
                chat_id,
                &ChatPatch {
                    vendor_session_ephemeral: Some(no_persistence),
                    ..Default::default()
                },
            )
        );
        cell.lock_recover().chat.vendor_session_ephemeral = no_persistence;
    }
}

impl ChatLifecycleManager {
    async fn bind_start_directory(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        chat: &mut Chat,
    ) -> Result<(), LifecycleError> {
        if let Some(wt) = &chat.worktree_path
            && !self.shared.deps.path_exists(wt)
        {
            return Err(LifecycleError::WorktreeMissing(wt.clone()));
        }

        if !chat.no_project && chat.worktree_path.is_none() && chat.bound_project_path.is_none() {
            let _guard = self.folder_locks.acquire(&chat.project_id).await;
            chat.bound_project_path = self.shared.deps.bind_project_path(&chat.id)?;
            cell.lock_recover().chat.bound_project_path = chat.bound_project_path.clone();
        }
        Ok(())
    }

    async fn do_start_chat(&self, chat_id: &str, opening: bool) -> Result<(), LifecycleError> {
        self.load_chat_for_start(chat_id).await?;

        let cell = self
            .get_active(chat_id)
            .ok_or_else(|| LifecycleError::NotLoaded(chat_id.to_string()))?;

        let (spawned, process, mut chat) = {
            let guard = cell.lock_recover();
            (
                guard.session.as_ref().is_some_and(|s| s.is_spawned()),
                guard.session.as_ref().and_then(|s| s.get_process_info()),
                guard.chat.clone(),
            )
        };
        if spawned {
            if let Some(process) = process {
                self.shared.emit(DaemonEvent::ProcessStarted {
                    chat_id: chat_id.to_string(),
                    process,
                });
            }
            return Ok(());
        }

        self.bind_start_directory(&cell, &mut chat).await?;
        let project_path = self.shared.deps.chat_project_path(&chat);
        // Clear a dead resume target (and stamp the loss) before it is read
        // into `SessionOptions.chat_id` below.
        self.mark_context_lost_if_needed(chat_id, &mut chat);
        let plan = self.resolve_spawn_plan(&chat, project_path).await?;

        self.shared
            .deps
            .prepare_session_spawn(chat_id, &chat.adapter_id)
            .await?;
        let session = self.create_start_session(chat_id, &chat, plan.cwd)?;
        cell.lock_recover().session = Some(session.clone());

        let sink = self
            .event_handler
            .build_sink(chat_id, Some(session.id().to_string()));

        let mut options = self
            .session_spawn_options(chat_id, &chat, plan.no_persistence)
            .await;
        cell.lock_recover()
            .starting_on(&options, chat.model.is_none());

        self.apply_no_persistence_flag(&chat.id, &cell, plan.no_persistence);

        options.read_only = cell.lock_recover().read_only;
        // Mainframe's own tools can start and message other chats.
        if !options.read_only {
            options.orchestration_mcp =
                self.shared.orchestration.issue(chat_id, session.id()).await;
        }
        self.spawn_and_announce(chat_id, session, options, sink, opening)
            .await?;
        Ok(())
    }
}
