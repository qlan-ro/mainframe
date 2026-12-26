use super::*;
use mainframe_types::chat::{ChatStatus, DisplayStatus};

impl ChatManager {
    fn check_idle_archive(
        &self,
        id: &str,
        expected: &str,
        side: Option<&str>,
    ) -> Result<(), ArchiveError> {
        let chat = self.get_chat(id).ok_or(ArchiveError::Changed)?;
        if chat.updated_at != expected
            || chat.temporary
            || chat.status == ChatStatus::Archived
            || chat.worktree_path.is_some()
            || chat.side_chat_id.as_deref() != side
            || chat.is_running == Some(true)
            || chat
                .display_status
                .is_some_and(|s| s != DisplayStatus::Idle)
            || chat.side_chat_running == Some(true)
            || chat.side_chat_waiting == Some(true)
            || chat.computer_waiting.is_some()
            || chat.orchestration.delegated_waiting == Some(true)
        {
            return Err(ArchiveError::Changed);
        }
        Ok(())
    }

    /// [`try_archive_chat`](Self::try_archive_chat) for callers with no one to
    /// tell: a refusal is logged.
    pub async fn archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Option<mainframe_services::workspace::WorktreeRemoval> {
        match self.try_archive_chat(chat_id, delete_worktree).await {
            Ok(removal) => removal,
            Err(error) => {
                tracing::warn!(chat_id, %error, "chat not archived");
                None
            }
        }
    }

    /// No session starts in the chat or its side chat until this returns. Both
    /// stop their tasks and sessions first: one that will not stop refuses the
    /// archive before anything is torn down. The side chat is then discarded
    /// before the worktree removal `delete_worktree` may trigger.
    pub async fn try_archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Result<Option<mainframe_services::workspace::WorktreeRemoval>, ArchiveError> {
        self.archive_if_unchanged(chat_id, delete_worktree, None)
            .await
    }

    pub async fn archive_if_unchanged(
        &self,
        chat_id: &str,
        delete_worktree: bool,
        expected_updated_at: Option<&str>,
    ) -> Result<Option<mainframe_services::workspace::WorktreeRemoval>, ArchiveError> {
        let refused = || match expected_updated_at {
            Some(_) => Err(ArchiveError::Changed),
            None => Ok(None),
        };
        let side_chat_id =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id), refused())
                .and_then(|chat| chat.side_chat_id);
        let held: Vec<&str> = side_chat_id
            .as_deref()
            .into_iter()
            .chain([chat_id])
            .collect();
        let _closing = self.lifecycle.claim_closing(&held).await;
        if let Some(expected) = expected_updated_at {
            self.check_idle_archive(chat_id, expected, side_chat_id.as_deref())?;
        }
        self.stop_archive_side_chat(side_chat_id.as_deref()).await?;
        let stopped = self.lifecycle.stop_for_archive(chat_id).await?;
        let written = storage_event!(
            self.shared, Some(chat_id); self.close_maintenance_queue(chat_id).await, refused()
        );
        self.end_agent_calls(chat_id).await;
        if let Some(side_chat_id) = side_chat_id
            && let Err(err) = self.discard_chat(&side_chat_id).await
        {
            tracing::warn!(chat_id, side_chat_id, error = %err, "failed to discard side chat before archiving its parent");
        }
        let removal = self
            .lifecycle
            .finish_archive_chat(chat_id, delete_worktree, stopped)
            .await;
        self.settle_closed_queue(chat_id, written).await;
        self.teardown.clear(chat_id, TeardownMode::Archive);
        self.shared.deps.tracker_remove_chat(chat_id);
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::ChatEnded {
                chat_id: chat_id.to_string(),
            });
        Ok(removal)
    }

    async fn stop_archive_side_chat(&self, side: Option<&str>) -> Result<(), ArchiveError> {
        if let Some(side_chat_id) = side {
            self.lifecycle
                .stop_with_tasks(side_chat_id)
                .await
                .map_err(|source| ArchiveError::SessionWouldNotStop {
                    chat_id: side_chat_id.to_owned(),
                    source,
                })?;
        }
        Ok(())
    }
}
