use super::*;
use crate::chat_manager::ArchiveError;
use mainframe_services::workspace::{AgreedLoss, WorktreeRemoval};

/// The chat as the archive read it before stopping it, for the steps after.
pub(crate) struct ArchiveStop {
    chat: Option<Chat>,
}

impl ChatLifecycleManager {
    /// The archive's first step: stops the chat's background tasks and then its
    /// session. A session that will not stop keeps its handle, and nothing else
    /// has been torn down.
    pub(crate) async fn stop_for_archive(
        &self,
        chat_id: &str,
    ) -> Result<ArchiveStop, ArchiveError> {
        let chat = self.chat_or_db(chat_id);
        self.stop_with_tasks(chat_id).await.map_err(|source| {
            ArchiveError::SessionWouldNotStop {
                chat_id: chat_id.to_owned(),
                source,
            }
        })?;
        Ok(ArchiveStop { chat })
    }

    /// Stops the chat's tasks while its session can still stop them itself, then the session.
    pub(crate) async fn stop_with_tasks(&self, chat_id: &str) -> Result<(), AdapterError> {
        self.kill_tasks(chat_id).await;
        self.try_stop_chat(chat_id).await
    }

    /// Stops the chat's background tasks, through its session while it has one.
    pub(crate) async fn kill_tasks(&self, chat_id: &str) {
        let session = self
            .get_active(chat_id)
            .and_then(|cell| cell.lock_recover().session.clone());
        self.shared
            .deps
            .kill_tasks_for_chat(chat_id, None, session)
            .await;
    }

    /// Stops what could still write in the chat's folder, so a copy of a file there is its last
    /// version. True when `worktree_goes` but another chat uses the worktree too.
    pub(crate) async fn release_for_archive(
        &self,
        chat_id: &str,
        worktree_goes: bool,
        stop: &ArchiveStop,
    ) -> bool {
        let chat = &stop.chat;
        self.shared.orchestration.revoke(chat_id);
        let worktree_path = chat.as_ref().and_then(|c| c.worktree_path.clone());
        let mut shared = false;
        if let Some(path) = worktree_path.clone().filter(|_| worktree_goes) {
            shared = self
                .shared
                .worktree_used_by_another_chat(chat_id, &path)
                .await;
            if !shared {
                // Tracked tasks stopped with the session; this sweeps what else writes in the worktree.
                self.shared
                    .deps
                    .kill_tasks_for_chat(chat_id, Some(path), None)
                    .await;
            }
        }
        let project_path = chat
            .as_ref()
            .and_then(|c| self.shared.deps.chat_project_path(c));
        let effective_path = worktree_path.or_else(|| project_path.clone());
        self.release_launch_scope(chat_id, chat, &project_path, &effective_path)
            .await;
        shared
    }

    /// Marks the stopped chat archived. The in-memory per-chat state is dropped
    /// afterwards by the facade's `ChatTeardown`. Returns what became of the
    /// worktree when `delete_worktree` asked for its removal, with what may go along.
    pub(crate) async fn finish_archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: Option<AgreedLoss>,
        stop: ArchiveStop,
    ) -> Option<WorktreeRemoval> {
        let mut removal = None;
        if let (Some(agreed), Some(chat)) = (&delete_worktree, &stop.chat)
            && let Some(project_path) = self.shared.deps.chat_project_path(chat)
            && let Some(wt) = &chat.worktree_path
        {
            let branch = chat.branch_name.as_deref();
            // Checks again who uses it: another chat can attach while this one tears down.
            removal = Some(
                self.shared
                    .remove_unshared_worktree(chat_id, &project_path, wt, branch, agreed)
                    .await,
            );
        }
        self.finish_archive(chat_id);
        removal
    }

    /// `session/delete`'s last step, on a stopped chat already marked deleted:
    /// frees what an archive frees, but removes no worktree.
    pub(crate) async fn finish_delete_chat(&self, chat_id: &str, chat: &Chat) {
        self.shared.orchestration.revoke(chat_id);
        let project_path = self.shared.deps.chat_project_path(chat);
        let effective_path = chat.worktree_path.clone().or_else(|| project_path.clone());
        let chat = Some(chat.clone());
        self.release_launch_scope(chat_id, &chat, &project_path, &effective_path)
            .await;
        info!(chat_id, "chat deleted");
        self.shared.emit(DaemonEvent::ChatEnded {
            chat_id: chat_id.to_string(),
        });
    }

    /// Stop a running session without ending the chat, dropping its handle even when it would not stop.
    pub(crate) async fn stop_chat(&self, chat_id: &str) {
        if let Err(err) = self.try_stop_chat(chat_id).await {
            warn!(error = ?err, chat_id, "session.kill failed on stopChat");
            self.shared.orchestration.revoke(chat_id);
            if let Some(cell) = self.get_active(chat_id) {
                cell.lock_recover().session = None;
            }
        }
    }

    /// Stop a running session without ending the chat. A session that would
    /// not stop keeps its handle, so it still counts as running.
    pub(crate) async fn try_stop_chat(&self, chat_id: &str) -> Result<(), AdapterError> {
        let Some(cell) = self.get_active(chat_id) else {
            return Ok(());
        };
        let session = cell.lock_recover().session.clone();
        let Some(session) = session else {
            return Ok(());
        };
        // A Codex client closing toward an unconfirmed exit no longer counts as spawned.
        if session.is_spawned() || session.is_closing() {
            crate::types::kill_expected(&cell, session.as_ref(), false).await?;
        }
        self.shared.orchestration.revoke(chat_id);
        cell.lock_recover().session = None;
        Ok(())
    }

    /// Stops the chat's session and holds off other starts until the claim drops.
    pub(crate) async fn stop_and_hold_start(
        &self,
        chat_id: &str,
    ) -> Result<FlightClaim, LifecycleError> {
        let claim = self.hold_start(chat_id).await?;
        self.try_stop_chat(chat_id).await?;
        Ok(claim)
    }

    /// Waits out a start in flight and holds off others until the claim drops.
    pub(crate) async fn hold_start(&self, chat_id: &str) -> Result<FlightClaim, LifecycleError> {
        loop {
            match self.claim_start(chat_id).await {
                StartSlot::Claimed(claim) => return Ok(claim),
                StartSlot::Joined => {}
                StartSlot::Closing => return Err(LifecycleError::Closing(chat_id.to_owned())),
            }
        }
    }

    /// Stops the chat's session and marks it ended. The in-memory per-chat
    /// state is dropped afterwards by the facade's `ChatTeardown`.
    pub async fn end_chat(&self, chat_id: &str) {
        let Some(cell) = self.get_active(chat_id) else {
            return;
        };
        let session = cell.lock_recover().session.clone();

        self.shared
            .deps
            .kill_tasks_for_chat(chat_id, None, session.clone())
            .await;

        if let Some(session) = &session
            && let Err(err) = session.kill().await
        {
            warn!(error = ?err, chat_id, "session.kill failed on endChat");
        }
        self.shared.orchestration.revoke(chat_id);

        self.shared.best_effort(
            chat_id,
            self.shared.deps.chats_update(
                chat_id,
                &ChatPatch {
                    status: Some(ChatStatus::Ended),
                    ..Default::default()
                },
            ),
            (),
        );
        self.shared.emit(DaemonEvent::ChatEnded {
            chat_id: chat_id.to_string(),
        });
    }

    /// Stops the launch processes and tunnels in the directory of a chat that moved away.
    pub(crate) async fn release_moved_scope(&self, chat_id: &str) {
        let chat = self.chat_or_db(chat_id);
        let project_path = chat
            .as_ref()
            .and_then(|c| self.shared.deps.chat_project_path(c));
        let effective_path = chat
            .as_ref()
            .and_then(|c| c.worktree_path.clone())
            .or_else(|| project_path.clone());
        self.release_launch_scope(chat_id, &chat, &project_path, &effective_path)
            .await;
    }

    /// Whether a session not sent yet runs a server there. Once a newer chat
    /// exists in the folder, the session was sent and is that chat.
    pub(super) fn unsent_session_uses(
        &self,
        chat: &Chat,
        chats: &[Chat],
        project_path: &str,
        effective_path: &str,
    ) -> bool {
        let newest_chat = chats
            .iter()
            .filter(|c| c.directory_override().unwrap_or(project_path) == effective_path)
            .map(|c| c.created_at.as_str())
            .fold(chat.created_at.as_str(), std::cmp::max);
        self.shared
            .deps
            .unsent_session_launched(&chat.project_id, effective_path, newest_chat)
    }

    async fn release_launch_scope(
        &self,
        chat_id: &str,
        chat: &Option<Chat>,
        project_path: &Option<String>,
        effective_path: &Option<String>,
    ) {
        if let (Some(chat), Some(project_path), Some(effective_path)) =
            (chat, project_path, effective_path)
        {
            let chats = storage_event!(
                self.shared, Some(chat_id);
                self.shared.deps.chats_list(&chat.project_id)
            );
            let last_user =
                is_last_active_chat_for_scope(&chats, project_path, effective_path, chat_id)
                    && !self.unsent_session_uses(chat, &chats, project_path, effective_path);
            if last_user {
                if let Some(fut) = self
                    .shared
                    .deps
                    .stop_launch_processes(&chat.project_id, effective_path)
                {
                    fut.await;
                }
                if let Some(fut) = self
                    .shared
                    .deps
                    .stop_scope_tunnels(&chat.project_id, effective_path)
                {
                    fut.await;
                }
                self.shared.emit(DaemonEvent::LaunchScopeReleased {
                    project_id: chat.project_id.clone(),
                    effective_path: effective_path.clone(),
                });
            }
        }
    }
}
