//! Temporary-chat discard (#346 rule 5) and the per-chat live-state teardown
//! it shares with `config_api.rs::remove_project`.
use super::*;
use crate::chat_teardown::TeardownMode;
use mainframe_types::http_status::NotFound;
use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// The per-chat teardown `remove_project` runs for every chat in a removed
    /// project, extracted so `discard_chat` reuses the exact same steps: stop
    /// the chat ([`Self::stop_live_chat`]), then forget it
    /// ([`Self::forget_live_chat`]). A session that will not stop keeps its
    /// handle and the chat's state.
    pub(super) async fn teardown_live_chat(&self, chat: &Chat) -> Result<(), AdapterError> {
        self.stop_live_chat(chat, &[&chat.id]).await?;
        self.forget_live_chat(chat);
        Ok(())
    }

    /// Cancels the calls and delegated work of a chat that is being stopped,
    /// then withdraws the credential requests those calls waited for.
    pub(super) async fn end_agent_calls(&self, chat_id: &str) {
        self.lifecycle.orchestration().stopping(chat_id).await;
        if let Some(waits) = self.shared.credential_waits.get() {
            waits.withdraw_chat(chat_id);
        }
    }

    /// Kills the chat's tasks, then its session. `going` are the chats that end
    /// with it: what any other chat runs in the worktree is left alone.
    pub(super) async fn stop_live_chat(
        &self,
        chat: &Chat,
        going: &[&str],
    ) -> Result<(), AdapterError> {
        let cell = self.get_active(&chat.id);
        let session = cell.as_ref().and_then(|c| c.lock_recover().session.clone());
        // A side chat's worktree_path mirrors its parent's (rule 2's seed), so
        // sweeping it here would SIGTERM the parent's own background work
        // (`## Established facts`, kill_tasks_for_chat). Pass no sweep path.
        let worktree_sweep_path = match &chat.worktree_path {
            Some(path)
                if !is_side_chat(chat) && !self.shared.worktree_used_beyond(going, path).await =>
            {
                Some(path.clone())
            }
            _ => None,
        };
        self.shared
            .deps
            .kill_tasks_for_chat(&chat.id, worktree_sweep_path, session.clone())
            .await;
        if let (Some(cell), Some(session)) = (&cell, &session) {
            crate::types::kill_expected(cell, session.as_ref(), false).await?;
        }
        Ok(())
    }

    /// Drops the active entry and message cache, forgets per-chat state
    /// (including pending gates and worktree offers), removes it from the
    /// tracker and the workflow-run store, and notifies the chat-surface
    /// `ChatEnded`.
    pub(super) fn forget_live_chat(&self, chat: &Chat) {
        self.shared.search_files.delete(&chat.id);
        self.lifecycle.orchestration().revoke(&chat.id);
        self.teardown.clear(&chat.id, TeardownMode::Discard);
        self.shared.deps.tracker_remove_chat(&chat.id);
        self.shared.deps.workflow_runs_remove_chat(&chat.id);
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::ChatEnded {
                chat_id: chat.id.clone(),
            });
    }

    /// Rule 5: discard a temporary chat. The route owns the 404 (unknown chat)
    /// and `fail` (non-temporary chat) responses; this assumes the caller
    /// already resolved and validated the chat.
    ///
    /// A side chat (temporary with a parent) skips `remove_scratch_dir` — the
    /// directory belongs to the parent, not the side chat (rule 2 copies
    /// `scratch_path` rather than minting a fresh one) — and re-syncs the
    /// parent's `side_chat_id` to `None` after the row is gone (rule 4). Any
    /// other temporary chat discards its own side chat first (AC 7), so a side
    /// chat never outlives the chat it belongs to. The directory stays while a
    /// chat its agent launched still runs there.
    pub async fn discard_chat(&self, chat_id: &str) -> Result<(), DiscardError> {
        let Some(chat) = self.shared.deps.chats_get(chat_id)? else {
            return Err(NotFound::unnamed("Session").into());
        };
        let side_chat = is_side_chat(&chat);

        if !side_chat && let Some(side_chat_id) = chat.side_chat_id.clone() {
            Box::pin(self.discard_chat(&side_chat_id)).await?;
        }

        self.end_agent_calls(chat_id).await;
        self.teardown_live_chat(&chat)
            .await
            .map_err(DiscardError::SessionWouldNotStop)?;
        if !side_chat {
            self.lifecycle.release_folder_of(&chat).await;
        }
        self.shared.deps.attachment_delete_chat(chat_id).await;
        if !side_chat
            && let Some(scratch_path) = &chat.scratch_path
            && !self.scratch_shared(&chat, scratch_path)?
        {
            // NotFound counts as success (already gone); any other error stops
            // here so the row is not deleted and a retry stays possible.
            self.shared
                .deps
                .remove_scratch_dir(scratch_path)
                .await
                .map_err(DiscardError::ScratchDir)?;
        }
        self.shared.deps.chats_delete(chat_id)?;
        self.shared.deps.emit_event(DaemonEvent::ChatEnded {
            chat_id: chat_id.to_string(),
        });

        if side_chat && let Some(parent_id) = chat.parent_chat_id.clone().flatten() {
            self.sync_parent_side_chat_id(&parent_id, None);
        }
        Ok(())
    }

    /// Removes a chat whose first prompt was refused. Nothing ran in it, so its folder's processes and launches are
    /// somebody else's and keep running, and its worktree stays. A chat that was used after all is kept.
    pub async fn discard_unsent_chat(&self, chat_id: &str) -> Result<(), DiscardError> {
        let _closing = self.lifecycle.claim_closing(&[chat_id]).await;
        let Some(chat) = self.shared.deps.chats_get(chat_id)? else {
            return Ok(());
        };
        if self.session_is_spawned(chat_id) || chat.vendor_session_id.is_some() {
            return Ok(());
        }
        self.forget_live_chat(&chat);
        self.shared.deps.chats_delete(chat_id)?;
        self.shared.deps.emit_event(DaemonEvent::ChatEnded {
            chat_id: chat_id.to_string(),
        });
        Ok(())
    }

    fn scratch_shared(&self, chat: &Chat, scratch_path: &str) -> Result<bool, SeamError> {
        let chats = self.shared.deps.chats_list(&chat.project_id)?;
        Ok(chats.iter().any(|other| {
            other.id != chat.id && other.scratch_path.as_deref() == Some(scratch_path)
        }))
    }
}
