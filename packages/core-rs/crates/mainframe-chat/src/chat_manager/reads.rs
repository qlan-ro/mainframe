//! Registry/queue reads, enriched registry reads, and in-memory cache sync.
use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub fn get_chat(&self, chat_id: &str) -> Option<Chat> {
        storage_event!(self.shared, Some(chat_id); self.try_get_chat(chat_id), None)
    }

    pub fn try_get_chat(
        &self,
        chat_id: &str,
    ) -> Result<Option<Chat>, mainframe_types::seam_error::SeamError> {
        let chat = match self.get_active(chat_id) {
            Some(cell) => Some(cell.lock_recover().chat.clone()),
            None => self.shared.deps.chats_get(chat_id)?,
        };
        Ok(chat.map(|mut chat| {
            self.shared.enrich(&mut chat);
            chat
        }))
    }

    pub fn list_chats(
        &self,
        project_id: &str,
    ) -> Result<Vec<Chat>, mainframe_types::seam_error::SeamError> {
        Ok(self.enrich_all(self.shared.deps.chats_list(project_id)?))
    }

    pub fn list_all_chats(&self) -> Result<Vec<Chat>, mainframe_types::seam_error::SeamError> {
        Ok(self.enrich_all(self.shared.deps.chats_list_all()?))
    }

    pub fn enrich_all(&self, mut chats: Vec<Chat>) -> Vec<Chat> {
        let mut cache = self.shared.enrich_cache();
        for chat in &mut chats {
            self.shared.enrich_with(chat, &mut cache);
        }
        chats
    }

    pub async fn lock_project_folders(&self, project_id: &str) -> tokio::sync::OwnedMutexGuard<()> {
        self.lifecycle.folder_locks.acquire(project_id).await
    }

    pub fn is_chat_starting_or_running(&self, chat_id: &str) -> bool {
        self.lifecycle.is_starting(chat_id) || self.is_chat_running(chat_id)
    }

    pub fn is_chat_running(&self, chat_id: &str) -> bool {
        self.get_active(chat_id)
            .is_some_and(|cell| crate::types::running_session(&cell).is_some())
    }

    pub fn get_session_for_chat(&self, chat_id: &str) -> Option<Arc<dyn AdapterSession>> {
        self.get_active(chat_id)
            .and_then(|c| c.lock_recover().session.clone())
    }

    /// The adapter's last context breakdown for a chat in memory, if any.
    pub fn get_context_breakdown(
        &self,
        chat_id: &str,
    ) -> Option<mainframe_types::adapter::ContextBreakdown> {
        self.get_active(chat_id)
            .and_then(|c| c.lock_recover().context_breakdown.clone())
    }

    /// The catalog the chat's current session reported, `None` until it
    /// reports one; another session's is never returned.
    pub fn get_provider_commands(
        &self,
        chat_id: &str,
    ) -> Option<Vec<mainframe_types::command::ProviderCommand>> {
        let cell = self.get_active(chat_id)?;
        let active = cell.lock_recover();
        let session = active.session.as_ref()?.id();
        let catalog = active.provider_commands.as_ref()?;
        (catalog.session_id == session).then(|| catalog.commands.clone())
    }

    /// Return all queued refs for a chat, oldest-first (enqueue order) —
    /// `queue_state` snapshots render in this order, so it is part of the wire
    /// contract, not a courtesy.
    pub fn get_queued_for_chat(&self, chat_id: &str) -> Vec<QueuedMessageRef> {
        self.shared.queued_for_chat(chat_id)
    }

    /// Announce the chat's current queued snapshot on the chat-surface seam
    /// (`_mainframe.dev/queue_state` on the facade). Always the full set.
    pub(super) fn notify_queue_changed(&self, chat_id: &str) {
        self.event_handler.notify_chat_surface(
            crate::chat_surface::ChatSurfaceEvent::QueueChanged {
                chat_id: chat_id.to_string(),
                refs: self.get_queued_for_chat(chat_id),
            },
        );
    }

    #[cfg(test)]
    pub(crate) fn handle_queued_processed(&self, chat_id: &str, uuid: &str) {
        self.shared.handle_queued_processed(chat_id, uuid);
    }

    // ── registry reads (enriched) ────────────────────────────────────────────

    pub fn list_filtered(
        &self,
        project_id: Option<&str>,
        tags_all: Option<&[String]>,
        has_worktree: bool,
        include_archived: bool,
        include_temporary: bool,
    ) -> Result<Vec<Chat>, mainframe_types::seam_error::SeamError> {
        Ok(self.enrich_all(self.shared.deps.chats_list_filtered(
            project_id,
            tags_all,
            has_worktree,
            include_archived,
            include_temporary,
        )?))
    }

    /// Working directory for `chatId`: the worktree path when present and still on
    /// disk, else the project root. `None` when the chat/project is unknown or the
    /// worktree was deleted (`worktreeMissing`).
    pub fn get_effective_path(&self, chat_id: &str) -> Option<String> {
        let chat = self.get_chat(chat_id)?;
        if let Some(wt) = chat.worktree_path.clone() {
            if chat.worktree_missing == Some(true) {
                return None;
            }
            return Some(wt);
        }
        self.shared.deps.chat_project_path(&chat)
    }

    // ── in-memory cache sync + out-of-band broadcast ─────────────────────────

    /// Apply the tuning and `pinned` fields of an already-persisted patch to the
    /// cached active chat (same staleness guard as `sync_chat_tags`). Only
    /// present fields are written; every other `ChatPatch` field is ignored
    /// because the tuning/pinned PATCH routes are the only callers.
    pub fn sync_chat_fields(&self, chat_id: &str, partial: ChatPatch) {
        let Some(cell) = self.get_active(chat_id) else {
            return;
        };
        let mut guard = cell.lock_recover();
        if let Some(v) = partial.tuning.effort {
            guard.chat.tuning.effort = Some(v);
        }
        if let Some(v) = partial.tuning.fast {
            guard.chat.tuning.fast = Some(v);
        }
        if let Some(v) = partial.tuning.ultracode {
            guard.chat.tuning.ultracode = Some(v);
        }
        if let Some(v) = partial.tuning.adaptive_thinking {
            guard.chat.tuning.adaptive_thinking = Some(v);
        }
        if let Some(v) = partial.pinned {
            guard.chat.pinned = Some(v);
        }
    }

    /// Broadcast `chat.updated` for a chat whose fields were persisted out-of-band
    /// (e.g. the tuning PATCH or worktree deletion).
    pub fn emit_chat_updated(&self, chat_id: &str) {
        if let Some(chat) = self.shared.chat_or_db(chat_id) {
            self.emit(DaemonEvent::ChatUpdated { chat, reason: None });
        }
    }

    pub fn apply_cleared_worktree_base(&self, base: &mainframe_db::ClearedWorktreeBase) {
        if let Some(cell) = self.get_active(&base.chat_id) {
            let mut guard = cell.lock_recover();
            let chat = &mut guard.chat;
            if chat.project_id == base.project_id
                && chat.worktree_path == base.worktree_path
                && chat.branch_name.as_deref() == Some(base.branch_name.as_str())
            {
                chat.base_branch = None;
            }
        }
        self.emit_chat_updated(&base.chat_id);
    }

    pub fn emit_worktree_deleted(&self, chat_id: &str) {
        if let Err(error) = self.shared.clear_missing_worktree_base(chat_id) {
            tracing::warn!(chat_id, %error, "failed to clear the removed worktree's base branch");
        }
        self.emit_chat_updated(chat_id);
    }

    /// Whether an archive, a delete or a project removal is closing the chat.
    pub fn is_closing(&self, chat_id: &str) -> bool {
        self.lifecycle.is_closing(chat_id)
    }

    /// Whether the daemon stopped the chat's session mid-turn, with none started since.
    pub fn was_cut_short(&self, chat_id: &str) -> bool {
        self.get_active(chat_id)
            .is_some_and(|cell| cell.lock_recover().cut_short)
    }

    /// Re-reads a chat's agent lineage and delegation state into its cached
    /// cell, then announces the chat. The orchestration server calls this when
    /// a task, the lineage, or the chat's agent outbox changes; without it the
    /// cell keeps what was read when the chat loaded.
    pub fn refresh_agent_lineage(&self, chat_id: &str) {
        if let Some(cell) = self.get_active(chat_id)
            && let Some(row) =
                storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id))
        {
            let mut guard = cell.lock_recover();
            guard.chat.orchestration = row.orchestration;
            guard.chat.parent_chat_id = row.parent_chat_id;
        }
        self.emit_chat_updated(chat_id);
    }

    pub async fn stop_worktree_services(
        &self,
        project_id: &str,
        worktree_path: &str,
    ) -> Result<Vec<String>, mainframe_types::seam_error::SeamError> {
        self.stop_worktree_services_with_aliases(project_id, worktree_path, &[])
            .await
    }

    pub async fn stop_worktree_services_with_aliases(
        &self,
        project_id: &str,
        worktree_path: &str,
        aliases: &[&str],
    ) -> Result<Vec<String>, mainframe_types::seam_error::SeamError> {
        let canonical = tokio::fs::canonicalize(worktree_path).await.ok();
        let mut paths = std::collections::HashSet::from([worktree_path.to_string()]);
        if let Some(path) = &canonical {
            paths.insert(path.to_string_lossy().into_owned());
        }
        paths.extend(aliases.iter().map(|path| (*path).to_owned()));
        let mut chats = Vec::new();
        for chat in self.shared.deps.chats_list_all()? {
            if chat.project_id != project_id {
                continue;
            }
            let Some(path) = chat.worktree_path.as_deref() else {
                continue;
            };
            let matches = std::path::Path::new(path) == std::path::Path::new(worktree_path)
                || (canonical.is_some() && tokio::fs::canonicalize(path).await.ok() == canonical);
            if matches {
                paths.insert(path.to_string());
                chats.push(chat.id);
            }
        }
        for path in paths {
            if let Some(stop) = self.shared.deps.stop_launch_processes(project_id, &path) {
                stop.await;
            }
            if let Some(stop) = self.shared.deps.stop_scope_tunnels(project_id, &path) {
                stop.await;
            }
        }
        Ok(chats)
    }

    #[cfg(test)]
    pub async fn notify_worktree_deleted(&self, project_id: &str, worktree_path: &str) {
        for chat_id in storage_event!(
            self.shared,
            self.stop_worktree_services(project_id, worktree_path).await
        ) {
            self.emit_chat_updated(&chat_id);
        }
    }

    /// Live-apply resolved tuning to the running session, if any, then broadcast the chat.
    pub async fn apply_tuning(&self, chat_id: &str) {
        apply_tuning_impl(&self.shared.active_chats, &self.shared.deps, chat_id).await;
        self.emit_chat_updated(chat_id);
    }

    /// Record a mention and refresh the session context.
    pub fn add_mention(&self, chat_id: &str, mention: SessionMention) {
        storage_event!(
            self.shared, Some(chat_id);
            self.shared.deps.chats_add_mention(chat_id, &mention)
        );
        self.emit(DaemonEvent::ContextUpdated {
            chat_id: chat_id.to_string(),
            file_paths: None,
        });
    }
}
