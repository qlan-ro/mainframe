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
        self.shared.emit(DaemonEvent::Error {
            chat_id: Some(chat_id.to_string()),
            error: error.to_string(),
        });
    }

    /// Resolves `chat`'s effective spawn cwd (a non-project chat's scratch
    /// directory is ensured to exist, created lazily on first use and
    /// recreated if deleted since) and the no-persistence decision.
    pub(super) async fn resolve_spawn_plan(
        &self,
        chat: &Chat,
        project_path: Option<String>,
    ) -> Result<SpawnPlan, LifecycleError> {
        let cwd = chat_cwd(
            chat.worktree_path.as_deref(),
            chat.scratch_path.as_deref(),
            project_path,
        )
        .ok_or_else(|| NotFound::new("Project", chat.project_id.clone()))?;
        // A non-project chat has no project directory to check — its cwd is
        // its own scratch path, ensured to exist just below.
        if chat.worktree_path.is_none() && !chat.no_project && !self.shared.deps.path_exists(&cwd) {
            return Err(LifecycleError::ProjectDirMissing(cwd));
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

        if let Some(wt) = &chat.worktree_path
            && !self.shared.deps.path_exists(wt)
        {
            return Err(LifecycleError::WorktreeMissing(wt.clone()));
        }

        let project_path = self.shared.deps.projects_get_path(&chat.project_id);
        // Clear a dead resume target (and stamp the loss) before it is read
        // into `SessionOptions.chat_id` below.
        self.mark_context_lost_if_needed(chat_id, &mut chat);
        // The effective cwd (ensuring a non-project chat's scratch directory
        // along the way) and the no-persistence decision.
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
        cell.lock_recover().inherited_model =
            options.model.clone().filter(|_| chat.model.is_none());

        // The no-persistence flag write: persisted and mirrored into the active
        // chat before the spawn, so `on_init`'s stored provider id lands with
        // the right ephemeral flag already in place.
        self.apply_no_persistence_flag(&chat.id, &cell, plan.no_persistence);

        options.orchestration_mcp = self.shared.orchestration.issue(chat_id, session.id());
        self.spawn_and_announce(chat_id, session, options, sink, opening)
            .await?;
        Ok(())
    }
}
