use super::transcript_ready::RestorationClaim;
use super::*;

struct RestoredHistory {
    canonical: Option<Vec<ChatMessage>>,
    changed: bool,
    files: Option<mainframe_adapter_api::CollectedHistoryFiles>,
}

impl ChatLifecycleManager {
    pub(super) async fn do_load_chat(&self, chat_id: &str, mut ready: RestorationClaim) -> bool {
        let restored = self.restore_chat(chat_id, &mut ready).await;
        ready.finish();
        self.seed_worktree_baseline(chat_id).await;
        let Some(restored) = restored else {
            return false;
        };
        self.shared
            .deps
            .scan_loaded_history(chat_id, restored.canonical.as_deref(), restored.files)
            .await;
        restored.changed
    }

    async fn seed_worktree_baseline(&self, chat_id: &str) {
        let Some(chat) =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id))
        else {
            return;
        };
        if chat.status != ChatStatus::Active {
            return;
        }
        if let Some(project) = self.shared.deps.projects_get_path(&chat.project_id) {
            self.worktree_offers.seed_baseline(chat_id, &project).await;
        }
    }

    async fn restore_chat(
        &self,
        chat_id: &str,
        ready: &mut RestorationClaim,
    ) -> Option<RestoredHistory> {
        let prepared = self.prepare_load(chat_id).await;
        ready.track(self.get_active(chat_id));
        let (chat, effective_path) = prepared?;
        // Compose earlier segments even when the active session has no transcript.
        let composed = crate::chat_manager::compose_if_multi(self.shared.deps.as_ref(), chat_id)
            .await
            .map(|result| match result {
                Ok(history) => Some((history.messages, history.active_from)),
                Err(error) => {
                    warn!(chat_id, %error, "failed to compose chat history");
                    None
                }
            });
        let canonical = composed.is_none();
        let own_id = chat.vendor_session_id.clone();
        // A pending fork snapshot can resume before the new session writes its own transcript.
        let fork_source = storage_event!(
            self.shared, Some(chat_id);
            self.shared.deps.get_pending_fork(chat_id),
            None
        )
        .map(|pending| pending.fork_source);
        if own_id.is_none() && fork_source.is_none() {
            return composed.map(|history| self.restore_snapshot(chat_id, history, false));
        }

        let session = self.create_restore_session(&chat, effective_path, fork_source)?;

        let history = match composed {
            Some(history) => history,
            None => history::load_session_history(chat_id, session.as_ref(), &self.shared).await,
        };
        let mut restored = self.restore_snapshot(chat_id, history, canonical);
        restored.files = session.take_history_files();
        Some(restored)
    }

    fn create_restore_session(
        &self,
        chat: &Chat,
        effective_path: String,
        fork_source: Option<mainframe_types::adapter::ForkSource>,
    ) -> Option<Arc<dyn mainframe_adapter_api::AdapterSession>> {
        let session = self.shared.deps.create_session(
            &chat.adapter_id,
            SessionOptions {
                codex_home: None,
                project_path: effective_path,
                chat_id: chat.vendor_session_id.clone(),
                mainframe_chat_id: chat.id.clone(),
                session_file_path: chat.session_file_path.clone(),
                fork_source,
            },
        )?;
        if let Some(cell) = self.get_active(&chat.id) {
            cell.lock_recover().session = Some(session.clone());
        }
        Some(session)
    }

    fn restore_snapshot(
        &self,
        chat_id: &str,
        history: Option<(Vec<ChatMessage>, usize)>,
        canonical: bool,
    ) -> RestoredHistory {
        let cold = self.shared.messages.lock_recover().get(chat_id).is_none();
        let window = self.shared.history_cache.take_window(chat_id);
        let mut window_held = false;
        let (scan_history, cache_reloaded) = match history {
            Some((messages, active_from)) => {
                let (messages, changed) =
                    self.restore_loaded_history(chat_id, messages, active_from);
                // A window read from pages carries no permission gate. When the
                // full history restores one, the client must replay to see it.
                let gated = self.shared.permissions.lock_recover().has_pending(chat_id);
                if let Some(window) = window.as_deref().filter(|_| changed && !gated) {
                    window_held = self.window_held(chat_id, window, &messages);
                }
                (canonical.then_some(messages), changed)
            }
            None => (None, false),
        };
        let served = self.shared.history_cache.consume_served(chat_id) || window_held;
        if cache_reloaded && !(cold && served) {
            chat_surface::notify(
                self.chat_surface.get(),
                ChatSurfaceEvent::Resync {
                    chat_id: chat_id.to_string(),
                },
            );
        }
        RestoredHistory {
            canonical: scan_history,
            changed: cache_reloaded,
            files: None,
        }
    }

    /// Whether the client's paged first window is the tail of the history that
    /// just loaded in full, so nothing needs replaying.
    fn window_held(
        &self,
        chat_id: &str,
        window: &[crate::window_marker::Mark],
        full: &[ChatMessage],
    ) -> bool {
        let categories = self.shared.deps.get_tool_categories(chat_id);
        let display =
            self.shared
                .deps
                .prepare_messages_for_client(chat_id, full, categories.as_ref());
        crate::window_marker::matches_tail(window, &display)
    }

    fn restore_loaded_history(
        &self,
        chat_id: &str,
        messages: Vec<ChatMessage>,
        active_from: usize,
    ) -> (Vec<ChatMessage>, bool) {
        if messages.is_empty() {
            return (messages, false);
        }
        let (messages, changed) =
            history::restore_history(&mut self.shared.messages.lock_recover(), chat_id, messages);
        self.shared
            .permissions
            .lock_recover()
            .restore_pending_permission(chat_id, &messages[active_from.min(messages.len())..]);
        self.shared.mark_history_restored(chat_id);
        (messages, changed)
    }
}

impl ChatLifecycleManager {
    async fn prepare_load(&self, chat_id: &str) -> Option<(Chat, String)> {
        let Some(mut chat) =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id), None)
        else {
            warn!(chat_id, "chat not found");
            return None;
        };
        let caps = self.shared.deps.adapter_capabilities(&chat.adapter_id);
        chat.permission_mode = chat.permission_mode.map(|mode| caps.supported_mode(mode));
        self.shared.active_chats.insert(
            chat_id.to_string(),
            Arc::new(Mutex::new(ActiveChat::new(chat.clone(), None))),
        );
        self.shared.messages.lock_recover().pin(chat_id);

        // Before any resume target is read below, a dead ephemeral session's
        // context loss must be marked (clears `vendor_session_id`, so the early
        // return just past it fires and no session is created).
        self.mark_context_lost_if_needed(chat_id, &mut chat);

        let project_path = self.shared.deps.projects_get_path(&chat.project_id);
        let effective_path = chat_cwd(
            chat.worktree_path.as_deref(),
            chat.scratch_path.as_deref(),
            project_path.clone(),
        )?;
        if let Some(wt) = &chat.worktree_path
            && !self.shared.deps.path_exists(wt)
        {
            return None;
        }

        Some((chat, effective_path))
    }
}
