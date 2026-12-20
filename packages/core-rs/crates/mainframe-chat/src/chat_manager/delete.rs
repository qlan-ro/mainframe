//! `session/delete`'s soft delete. The chat stops the way an archive stops
//! it, then every read skips it. Its worktree, branch, provider transcript
//! and attachments stay where they are.

use std::future::Future;

use super::*;

impl ChatManager {
    pub async fn hold_for_cleanup(&self, ids: &[&str]) -> impl Send + use<> {
        self.lifecycle.claim_closing(ids).await
    }

    /// Deletes the chat once its side chat, tasks and session have stopped and
    /// `stopped` (the caller's own teardown, run while no session can start)
    /// has run. `Ok(false)` when the chat is unknown or already deleted. On an
    /// error nothing is deleted, so a retry can finish the job.
    pub async fn delete_chat(
        &self,
        chat_id: &str,
        stopped: impl Future<Output = ()>,
    ) -> Result<bool, DeleteError> {
        let Some(chat) = self.shared.deps.chats_get(chat_id)? else {
            return Ok(false);
        };
        if is_side_chat(&chat) {
            return Err(DeleteError::SideChat);
        }
        let side_chat_id = chat.side_chat_id.clone();
        let held: Vec<&str> = side_chat_id
            .iter()
            .map(String::as_str)
            .chain([chat_id])
            .collect();
        let _closing = self.lifecycle.claim_closing(&held).await;
        for id in &held {
            self.lifecycle.stop_with_tasks(id).await.map_err(|source| {
                DeleteError::SessionWouldNotStop {
                    chat_id: (*id).to_owned(),
                    source,
                }
            })?;
        }
        self.lifecycle.orchestration().stopping(chat_id).await;
        stopped.await;
        if !self.shared.deps.chats_mark_deleted(chat_id)? {
            return Ok(false);
        }
        self.finish_delete(&chat, side_chat_id).await;
        Ok(true)
    }

    /// Everything after the row is marked: none of it can undo the delete.
    async fn finish_delete(&self, chat: &Chat, side_chat_id: Option<String>) {
        let chat_id = chat.id.as_str();
        let written = self
            .close_maintenance_queue(chat_id)
            .await
            .unwrap_or_else(|error| {
                self.shared.report_storage_error(Some(chat_id), &error);
                Vec::new()
            });
        if let Some(side_chat_id) = side_chat_id
            && let Err(error) = self.discard_chat(&side_chat_id).await
        {
            tracing::warn!(chat_id, side_chat_id, %error, "failed to discard the side chat of a deleted chat");
        }
        self.lifecycle.finish_delete_chat(chat_id, chat).await;
        self.settle_closed_queue(chat_id, written).await;
        self.shared.queued_contexts.forget_chat(chat_id);
        self.forget_live_chat(chat);
    }
}
