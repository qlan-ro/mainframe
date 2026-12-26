//! History, context, and degraded-recovery delegations off the `ChatManager` facade.
use super::*;
use crate::message_cache::SharedHistory;
use mainframe_adapter_api::AdapterError;
use mainframe_types::sync::LockExt as _;

pub use mainframe_types::resume::ResumeSnapshot;

impl ChatManager {
    pub async fn get_messages(&self, chat_id: &str) -> SharedHistory {
        self.try_get_messages(chat_id, false)
            .await
            .unwrap_or_default()
    }

    pub async fn try_get_messages(
        &self,
        chat_id: &str,
        explicit_retry: bool,
    ) -> Result<SharedHistory, AdapterError> {
        self.lifecycle.await_restoring(chat_id).await;
        // Wait out an in-flight offload before reading the cache/registry: an
        // offload that just cleared the cache must not race a reader that would
        // otherwise see a half-cleared cache and skip straight to disk
        // (harmless) or, conversely, read a cache the offload is about to
        // clear.
        self.lifecycle.await_offload(chat_id).await;

        let (claim, shared_result) = loop {
            if let Some(cached) = self.cached_messages(chat_id) {
                self.lifecycle.touch(chat_id);
                return Ok(cached);
            }
            match self.lifecycle.claim_history_result(chat_id).await {
                Ok(claim) => break claim,
                Err(Some(result)) if !explicit_retry => {
                    return result.map_err(AdapterError::Message);
                }
                Err(_) => continue,
            }
        };
        if !explicit_retry && let Some(error) = self.recent_history_failure(chat_id) {
            shared_result.get_or_init(|| Err(error.clone()));
            return Err(AdapterError::Message(error));
        }
        let started = std::time::Instant::now();
        let result = self.load_history_into_cache(chat_id).await;
        if let Err(error) = &result {
            self.shared.history_failures.lock_recover().insert(
                chat_id.to_owned(),
                (tokio::time::Instant::now(), error.to_string()),
            );
        }
        shared_result.get_or_init(|| result.as_ref().cloned().map_err(ToString::to_string));
        tracing::info!(
            chat_id,
            history_load_ms = started.elapsed().as_secs_f64() * 1000.0,
            success = result.is_ok(),
            "chat history load finished"
        );
        self.lifecycle.touch(chat_id);
        drop(claim);
        result
    }

    /// The history with the reply being written at its end, as the chat shows it.
    pub async fn try_get_live_messages(
        &self,
        chat_id: &str,
    ) -> Result<SharedHistory, AdapterError> {
        let settled = self.try_get_messages(chat_id, false).await?;
        let cache = self.shared.messages.lock_recover();
        let cached = cache.shared(chat_id).filter(|c| !c.is_empty());
        let settled = cached.unwrap_or(settled);
        let Some(partial) = self.event_handler.current_overlay_message(chat_id) else {
            return Ok(settled);
        };
        let mut live = settled.to_vec();
        live.push(partial);
        Ok(Arc::new(live))
    }

    fn recent_history_failure(&self, chat_id: &str) -> Option<String> {
        let mut failures = self.shared.history_failures.lock_recover();
        failures.retain(|_, (time, _)| time.elapsed() < std::time::Duration::from_millis(250));
        failures.get(chat_id).map(|(_, error)| error.clone())
    }

    fn cached_messages(&self, chat_id: &str) -> Option<SharedHistory> {
        let cached = self.shared.messages.lock_recover().shared(chat_id);
        cached.filter(|c| !c.is_empty())
    }

    /// The lead caller's actual disk read behind `claim_history`'s single
    /// flight: consult the history snapshot cache first (a hit skips the
    /// parse entirely), else load + remap as before and write a snapshot for
    /// next time; either way, cache in memory + restore any pending
    /// permission found in the transcript (when non-empty).
    async fn load_history_into_cache(&self, chat_id: &str) -> Result<SharedHistory, AdapterError> {
        let (history, active_from) = self.read_history(chat_id).await?;
        Ok(self.finish_history_load(chat_id, history, active_from))
    }

    /// The chat's history from its transcripts, and where the active segment's
    /// part of it starts.
    pub(super) async fn read_history(
        &self,
        chat_id: &str,
    ) -> Result<(SharedHistory, usize), AdapterError> {
        // Multi-segment chats compose from several transcripts; the snapshot
        // cache keys on one session's sources, so they bypass it.
        if let Some(composed) = self.shared.compose_and_pin(chat_id).await {
            let composed = composed?;
            return Ok((Arc::new(composed.messages), composed.active_from));
        }
        let Some(session) = self.history_session(chat_id) else {
            return Ok(Default::default());
        };
        let load = self.shared.load_cached_history(chat_id, session.as_ref());
        Ok((load.await?, 0))
    }

    /// Settles a read history into the in-memory cache and restores the pending
    /// permission it carries, only from the active segment's slice: a dangling
    /// request in an earlier segment's transcript is never revived. An empty
    /// history is never pinned.
    pub(super) fn finish_history_load(
        &self,
        chat_id: &str,
        history: SharedHistory,
        active_from: usize,
    ) -> SharedHistory {
        if history.is_empty() {
            return history;
        }
        let stored = {
            let mut messages = self.shared.messages.lock_recover();
            messages.set_and_snapshot(chat_id, history)
        };
        self.shared
            .permissions
            .lock_recover()
            .restore_pending_permission(chat_id, &stored[active_from.min(stored.len())..]);
        self.shared.mark_history_restored(chat_id);
        stored
    }

    /// Load messages from disk, bypassing the in-memory cache (session-files route
    /// needs subagent file changes absent from the cache during an active session).
    pub async fn get_messages_from_disk(&self, chat_id: &str) -> Vec<ChatMessage> {
        if let Some(composed) = compose_if_multi(self.shared.deps.as_ref(), chat_id).await {
            return composed.map(|history| history.messages).unwrap_or_default();
        }
        let Some(session) = self.history_session(chat_id) else {
            return Vec::new();
        };
        match session.load_history().await {
            Ok(history) => match self
                .shared
                .merge_idle_history(chat_id, Arc::new(remap_history(history, chat_id)))
            {
                Ok(history) => Arc::unwrap_or_clone(history),
                Err(_) => {
                    tracing::warn!(chat_id, "idle history provenance unavailable");
                    Vec::new()
                }
            },
            Err(_) => {
                tracing::warn!(chat_id, "getMessagesFromDisk failed");
                Vec::new()
            }
        }
    }

    /// Search must not activate every session or restore its pending permissions.
    pub async fn index_conversation<T: Send + 'static>(
        &self,
        chat_id: &str,
        build: impl FnOnce(&[mainframe_types::display::DisplayMessage]) -> T + Send + 'static,
    ) -> Result<T, AdapterError> {
        let raw = match self.cached_messages(chat_id) {
            Some(messages) => messages,
            None => self.read_history(chat_id).await?.0,
        };
        let deps = self.shared.deps.clone();
        let id = chat_id.to_owned();
        tokio::task::spawn_blocking(move || {
            let categories = deps.get_tool_categories(&id);
            let rows = deps.prepare_messages_for_client(&id, &raw, categories.as_ref());
            build(&rows)
        })
        .await
        .map_err(|_| AdapterError::Message("Could not index this session".into()))
    }

    /// Display history + transcript presence in one typed result, so the REST
    /// route (and the UI) can tell an empty thread from a deleted transcript.
    /// Reconciling here persists flag flips and broadcasts `chat.updated`.
    pub async fn get_display_messages(&self, chat_id: &str) -> ChatHistoryPayload {
        let (raw, transcript_missing) = mainframe_adapter_api::transcript_lookup::scope(async {
            let raw = self.get_messages(chat_id).await;
            let missing = match self.get_chat(chat_id) {
                Some(mut chat) => self.reconcile_transcript(&mut chat).await,
                None => false,
            };
            (raw, missing)
        })
        .await;
        let categories = self.shared.deps.get_tool_categories(chat_id);
        let messages =
            self.shared
                .deps
                .prepare_messages_for_client(chat_id, &raw, categories.as_ref());
        ChatHistoryPayload {
            messages,
            transcript_missing,
            workflow_runs: Vec::new(),
        }
    }

    /// Reconcile the persisted `transcriptMissing` flag against the transcript file
    /// on disk.
    pub async fn reconcile_transcript(&self, chat: &mut Chat) -> bool {
        crate::transcript_presence::reconcile_transcript_presence(&self.shared, chat).await
    }

    /// Forget the dead CLI session so the next send spawns fresh in the same chat row.
    pub async fn continue_here(&self, chat_id: &str) -> Result<(), DegradedRecoveryError> {
        crate::degraded_recovery::continue_here(&self.shared, &self.event_handler, chat_id).await
    }

    /// Detach the chat from its deleted worktree and rebind it to the project root.
    pub async fn continue_in_project_root(
        &self,
        chat_id: &str,
    ) -> Result<(), DegradedRecoveryError> {
        let claimed = self.config.claim_side_chat(chat_id).await;
        let _side_chat = claimed.map_err(|_busy| DegradedRecoveryError::SideChatBusy)?;
        crate::degraded_recovery::continue_in_project_root(&self.shared, chat_id).await?;
        self.config.move_side_chat(chat_id).await;
        Ok(())
    }

    /// Re-add the deleted worktree at its stored path from the stored branch (409 when branch gone).
    pub async fn recreate_worktree(&self, chat_id: &str) -> Result<(), DegradedRecoveryError> {
        crate::degraded_recovery::recreate_chat_worktree(&self.shared, chat_id).await
    }

    pub async fn get_subagent_history(
        &self,
        chat_id: &str,
        agent_id: String,
    ) -> Result<Vec<mainframe_types::display::DisplayMessage>, AdapterError> {
        let raw = self.subagent_rows(chat_id, agent_id).await?;
        Ok(self.prepare_child_history(chat_id, &raw))
    }

    /// Another agent's transcript of this chat (a sub-agent's or a workflow
    /// agent's), prepared as the chat's own history is.
    pub fn prepare_child_history(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
    ) -> Vec<mainframe_types::display::DisplayMessage> {
        let categories = self.shared.deps.get_tool_categories(chat_id);
        self.shared.deps.prepare_messages_for_client(
            chat_id,
            &crate::typed_history::typed_view(raw),
            categories.as_ref(),
        )
    }

    /// Build a stateless history-load session using the chat's worktree,
    /// scratch directory, or project path.
    pub(super) fn history_session(&self, chat_id: &str) -> Option<Arc<dyn AdapterSession>> {
        let chat = self.get_chat(chat_id)?;
        build_history_session(&self.shared.deps, &chat, chat_id)
    }

    pub async fn get_session_context(
        &self,
        chat_id: &str,
        project_path: &str,
    ) -> Result<SessionContext, mainframe_types::seam_error::SeamError> {
        let session = self.get_session_for_chat(chat_id);
        let adapter_id = self.get_chat(chat_id).map(|c| c.adapter_id);
        self.shared
            .deps
            .get_session_context(chat_id, project_path, session, adapter_id)
            .await
    }
}
