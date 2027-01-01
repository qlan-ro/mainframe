//! Turn-end refresh of a chat's persisted history caches.
use super::*;
use crate::history_validation::{HistoryValidation, SeenTranscript};
use mainframe_types::sync::LockExt as _;

/// A just-written history snapshot, in the shape the persisted tail needs:
/// the display history a cold restart would render, plus the validation a
/// restart checks before trusting anything built from it.
pub struct RefreshedHistory {
    pub messages: Vec<DisplayMessage>,
    pub validation: HistoryValidation,
}

impl ChatManager {
    /// Whether refreshing this chat starts a helper process to read its
    /// history (Codex runs a temporary app-server per read), for any of the
    /// native sessions a composed chat reads.
    pub fn history_refresh_spawns_process(&self, chat_id: &str) -> bool {
        let spawns = |adapter_id: &str| matches!(adapter_id, "codex" | "agy" | "grok");
        if let Some(layout) = self.multi_segment_layout(chat_id) {
            return layout
                .natives
                .iter()
                .any(|native| spawns(&native.adapter_id));
        }
        self.get_chat(chat_id)
            .is_none_or(|chat| spawns(&chat.adapter_id))
    }

    /// Reparses an idle chat's transcript from disk and rewrites its history
    /// snapshot, so the next daemon start restores it without a full read.
    /// The in-memory cache is not touched: the result reflects the files, not
    /// the live view. `None` when the chat is busy, not cacheable, or its
    /// files changed during the read.
    pub async fn refresh_history_cache(&self, chat_id: &str) -> Option<RefreshedHistory> {
        self.refresh_history_cache_as(chat_id, false).await
    }

    /// [`refresh_history_cache`](Self::refresh_history_cache); `background`
    /// (the turn-end refresh) reads with a capped parse budget so a chat the
    /// user opens meanwhile keeps its workers.
    pub async fn refresh_history_cache_as(
        &self,
        chat_id: &str,
        background: bool,
    ) -> Option<RefreshedHistory> {
        if !self.idle_history_eligible(chat_id) {
            return None;
        }
        let shown = self.shared.messages.lock_recover().generation(chat_id);
        if let Some(pinned) = self.shared.compose_pinned(chat_id, background).await {
            let (composed, validation) = pinned.ok()?;
            let active = composed.active_from.min(composed.messages.len());
            let mut messages = Arc::new(composed.messages);
            self.shared
                .preview_held_queue(chat_id, &mut messages)
                .ok()?;
            let read = self.refreshed(chat_id, &messages, active, validation?);
            self.mark_shown(chat_id, shown, messages.last(), &read.validation);
            return Some(read);
        }
        let chat = self.get_chat(chat_id)?;
        let session = build_history_session(&self.shared.deps, &chat, chat_id)?;
        let (raw, validation) = self
            .shared
            .refresh_cached_history(chat_id, session.as_ref(), background)
            .await?;
        tracing::debug!(chat_id, "refreshed history snapshot");
        let read = self.refreshed(chat_id, &raw, 0, validation);
        self.mark_shown(chat_id, shown, raw.last(), &read.validation);
        Some(read)
    }

    /// The live history of generation `shown` holds what this read found, so a
    /// later reopen looks only for what the transcript gained since.
    fn mark_shown(
        &self,
        chat_id: &str,
        shown: Option<u64>,
        newest: Option<&ChatMessage>,
        validation: &HistoryValidation,
    ) {
        self.shared.history_cache.mark_seen(
            chat_id,
            SeenTranscript {
                newest: newest.map(|message| message.id.clone()),
                validation: HistoryValidation {
                    generation: shown,
                    ..validation.clone()
                },
            },
        );
    }

    /// The display a cold restart renders from `raw`, and its validation with
    /// whether a permission is left pending from `raw[active..]`, the only
    /// part a restore revives one from.
    fn refreshed(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
        active: usize,
        mut validation: HistoryValidation,
    ) -> RefreshedHistory {
        let mut restored = PermissionManager::default();
        let asked = self.shared.asked_calls(chat_id);
        restored.restore_pending_permission(chat_id, &raw[active..], &asked);
        validation.permission_free = !restored.has_pending(chat_id);
        let categories = self.shared.deps.get_tool_categories(chat_id);
        let messages =
            self.shared
                .deps
                .prepare_messages_for_client(chat_id, raw, categories.as_ref());
        RefreshedHistory {
            messages,
            validation,
        }
    }
}
