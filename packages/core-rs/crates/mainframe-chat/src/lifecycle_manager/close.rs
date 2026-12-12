use super::*;
use crate::chat_manager::ArchiveError;
use mainframe_services::workspace::WorktreeRemoval;

impl ChatLifecycleManager {
    /// Stops the chat's work and marks it archived. The in-memory per-chat
    /// state is dropped afterwards by the facade's `ChatTeardown`. Returns what
    /// became of the worktree when `delete_worktree` asked for its removal. A
    /// session that will not stop keeps its handle and the chat stays open.
    pub async fn archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Result<Option<WorktreeRemoval>, ArchiveError> {
        let cell = self.get_active(chat_id);
        let session = cell.as_ref().and_then(|c| c.lock_recover().session.clone());
        let chat = self.chat_or_db(chat_id);

        let worktree_path = chat.as_ref().and_then(|c| c.worktree_path.clone());
        let shared = match &worktree_path {
            Some(path) if delete_worktree => {
                self.shared
                    .worktree_used_by_another_chat(chat_id, path)
                    .await
            }
            _ => true,
        };
        let sweep_path = worktree_path.clone().filter(|_| !shared);
        self.shared
            .deps
            .kill_tasks_for_chat(chat_id, sweep_path, session.clone())
            .await;

        if let Some(session) = &session
            && let Err(source) = session.kill().await
        {
            return Err(ArchiveError::SessionWouldNotStop {
                chat_id: chat_id.to_owned(),
                source,
            });
        }
        self.shared.orchestration.revoke(chat_id);

        let project_path = chat
            .as_ref()
            .and_then(|c| self.shared.deps.projects_get_path(&c.project_id));
        let effective_path = worktree_path.clone().or_else(|| project_path.clone());

        self.release_archived_scope(chat_id, &chat, &project_path, &effective_path)
            .await;

        let mut removal = None;
        if delete_worktree
            && let (Some(chat), Some(project_path)) = (&chat, &project_path)
            && let Some(wt) = &chat.worktree_path
        {
            let branch = chat.branch_name.as_deref();
            // Asked again: another chat can attach to the worktree while this one tears down.
            removal = Some(if shared {
                WorktreeRemoval::InUse
            } else {
                self.shared
                    .remove_unshared_worktree(chat_id, project_path, wt, branch)
                    .await
            });
        }

        self.finish_archive(chat_id).await;
        Ok(removal)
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
        if session.is_spawned() {
            crate::types::kill_expected(&cell, session.as_ref(), false).await?;
        }
        self.shared.orchestration.revoke(chat_id);
        cell.lock_recover().session = None;
        Ok(())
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

    async fn release_archived_scope(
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
                is_last_active_chat_for_scope(&chats, project_path, effective_path, chat_id);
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
