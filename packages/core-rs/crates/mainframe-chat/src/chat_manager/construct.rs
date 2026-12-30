//! `ChatManager` construction and top-level lifecycle plumbing.
use super::*;
use mainframe_types::sync::LockExt as _;

/// The five sub-manager collaborators, built in dependency order (offers →
/// event handler → lifecycle → permission handler → config) so `new` stays a
/// straight read of the assembled bundle.
pub(crate) struct Collaborators {
    pub(crate) event_handler: Arc<EventHandler>,
    pub(crate) lifecycle: Arc<ChatLifecycleManager>,
    pub(crate) permission_handler: ChatPermissionHandler,
    pub(super) config: ChatConfigManager,
    pub(crate) worktree_offers: Arc<WorktreeOfferRegistry>,
}

impl Collaborators {
    pub(crate) fn build(
        shared: &Arc<ChatShared>,
        self_ref: &Arc<std::sync::OnceLock<std::sync::Weak<ChatManager>>>,
    ) -> Self {
        let worktree_offers = Arc::new(WorktreeOfferRegistry::new(shared.clone()));
        let event_handler = Arc::new(EventHandler::new(shared.clone(), worktree_offers.clone()));
        let lifecycle = Arc::new(ChatLifecycleManager::new(
            shared.clone(),
            event_handler.clone(),
            worktree_offers.clone(),
        ));
        let permission_handler = plan_host::build(shared, &event_handler, &lifecycle, self_ref);
        let config =
            ChatConfigManager::new(shared.clone(), lifecycle.clone(), worktree_offers.clone());
        Self {
            event_handler,
            lifecycle,
            permission_handler,
            config,
            worktree_offers,
        }
    }
}

impl ChatManager {
    pub fn new(deps: Arc<dyn ChatManagerDeps>) -> Self {
        let shared = ChatShared::new(deps);

        // Unset until `attach_self()` runs (called from `build_chat_manager` once
        // the manager is behind an `Arc`); until then plan-mode's clear-context
        // follow-up send fails closed with a warning rather than silently no-oping.
        let self_ref: Arc<std::sync::OnceLock<std::sync::Weak<ChatManager>>> =
            Arc::new(std::sync::OnceLock::new());

        let collab = Collaborators::build(&shared, &self_ref);

        let emitter = shared.deps.clone();
        let worktree_setups = crate::worktree_setup::WorktreeSetups::new(Arc::new(move |event| {
            emitter.emit_event(event);
        }));
        let teardown = Arc::new(crate::chat_teardown::ChatTeardown {
            active_chats: shared.active_chats.clone(),
            messages: shared.messages.clone(),
            permissions: shared.permissions.clone(),
            worktree_offers: collab.worktree_offers.clone(),
            worktree_setups: worktree_setups.clone(),
            event_handler: collab.event_handler.clone(),
        });

        let offloader: Arc<dyn crate::idle_scanner::IdleOffloader> =
            Arc::new(crate::idle_offload::ChatOffload::new(
                shared.active_chats.clone(),
                shared.permissions.clone(),
                shared.queued_refs.clone(),
                collab.lifecycle.clone(),
                teardown.clone(),
            ));
        let releaser = Arc::new(crate::idle_release::ChatRelease::new(
            shared.clone(),
            collab.lifecycle.clone(),
        ));
        let mut idle_scanner =
            crate::idle_scanner::IdleSessionScanner::new(shared.active_chats.clone(), offloader)
                .with_releaser(releaser);
        idle_scanner.start();

        Self {
            shared,
            event_handler: collab.event_handler,
            lifecycle: collab.lifecycle,
            permission_handler: collab.permission_handler,
            config: collab.config,
            idle_scanner: Mutex::new(idle_scanner),
            compaction_scanner: Mutex::new(None),
            limit_sweep: Mutex::new(None),
            external_sessions: None,
            worktree_offers: collab.worktree_offers,
            worktree_setups,
            self_ref,
            handoff_locks: mainframe_runtime::sync::KeyedMutex::default(),
            texts: Default::default(),
            teardown,
        }
    }

    /// Build external-session scans over the manager's shared chat state.
    pub fn with_external_sessions<D: ExternalSessionDeps + 'static>(
        mut self,
        deps: Arc<D>,
    ) -> Self {
        self.external_sessions = Some(Arc::new(ExternalSessionService::new(
            deps,
            self.shared.clone(),
        )));
        self
    }

    /// Attach the chat-surface observer (the ACP facade hub). A manager built
    /// with none attached (most tests) emits no surface events —
    /// `EventHandler::notify_chat_surface` is a no-op until this runs.
    /// `permission_handler` gets the same surface: it owns the normal
    /// permission-answer path, which `EventHandler` never sees.
    pub fn with_chat_surface(self, surface: Arc<dyn crate::chat_surface::ChatSurface>) -> Self {
        self.event_handler.set_chat_surface(surface.clone());
        self.permission_handler.set_chat_surface(surface.clone());
        self.lifecycle.set_chat_surface(surface);
        self
    }

    /// Lets `PlanHostImpl::send_message` reach back into this manager for the
    /// clear-context follow-up send. Must run once, after the manager is behind
    /// an `Arc` (can't use `Arc::new_cyclic` without touching every `ChatManager::new`
    /// call site); idempotent, so a second call is a harmless no-op.
    pub fn attach_self(self: &Arc<Self>) {
        /* expected */
        let _ = self.self_ref.set(Arc::downgrade(self)); // First attachment wins.
        if self.shared.manager.get().is_none() {
            /* expected */
            let _ = self.shared.manager.set(Arc::downgrade(self));
        }
        self.report_setups();
        self.start_compaction_scanner();
        self.start_limit_sweep();
    }

    /// `ctx.chats.getExternalSessionService()` — `None` when the manager was
    /// built without one (e.g. a test harness that only needs the rest of the
    /// facade).
    pub fn external_session_service(&self) -> Option<Arc<dyn ExternalSessionFacade>> {
        self.external_sessions.clone()
    }

    pub(super) fn emit(&self, event: DaemonEvent) {
        self.shared.emit(event);
    }

    pub(super) fn get_active(&self, chat_id: &str) -> Option<Arc<Mutex<ActiveChat>>> {
        self.shared
            .active_chats
            .get(chat_id)
            .map(|e| e.value().clone())
    }

    /// A turn is in flight. Reads the live cell, not the DB row — the row lags
    /// behind by one write.
    pub fn is_chat_working(&self, chat_id: &str) -> bool {
        self.get_active(chat_id)
            .is_some_and(|cell| is_working(&cell.lock_recover().chat))
    }

    /// Epoch ms at which the chat's current turn was first observed running,
    /// as recorded once per turn in the live cell; `None` when no turn start
    /// is known. Every client and every resume replay reads this one value.
    pub fn turn_started_at_ms(&self, chat_id: &str) -> Option<i64> {
        self.get_active(chat_id)
            .and_then(|cell| cell.lock_recover().running_since_ms)
    }

    /// Stop background timers. Idempotent.
    pub fn dispose(&self) {
        self.idle_scanner.lock_recover().stop();
        for timer in [&self.compaction_scanner, &self.limit_sweep] {
            if let Some(handle) = timer.lock_recover().take() {
                handle.abort();
            }
        }
    }

    /// Call before the daemon stops the agents: their exits then leave running
    /// turns for the next boot to settle, and no queued prompt goes out.
    pub fn shut_down(&self) {
        self.dispose();
        self.shared
            .stopping
            .store(true, std::sync::atomic::Ordering::SeqCst);
    }

    /// Attach the viewer seam the idle display release consults
    /// (`chat_viewers.rs`). First attachment wins.
    pub fn attach_viewers(&self, viewers: Arc<dyn crate::chat_viewers::ChatViewers>) {
        /* expected */
        let _ = self.shared.viewers.set(viewers); // First attachment wins.
    }

    /// Attach what knows the chats waiting for a stored credential
    /// (`credential_waits.rs`). First attachment wins.
    pub fn attach_credential_waits(
        &self,
        waits: Arc<dyn crate::credential_waits::CredentialWaits>,
    ) {
        /* expected */
        let _ = self.shared.credential_waits.set(waits); // First attachment wins.
    }

    /// Whether the chat's agent still waits for a key, or to be told about it.
    #[must_use]
    pub fn awaits_env_key(&self, chat_id: &str) -> bool {
        let waits = self.shared.credential_waits.get();
        waits.is_some_and(|waits| !waits.env_keys_of(chat_id).is_empty())
    }

    /// A client started or stopped showing the chat: the idle display release
    /// counts it as use.
    pub fn note_viewing(&self, chat_id: &str) {
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().last_viewed_at = Some(mainframe_types::time::now_ms());
        }
        self.lifecycle.touch(chat_id);
    }

    /// The chat's in-memory "last used" clock, if it has a live cell.
    pub fn last_used_at(&self, chat_id: &str) -> Option<i64> {
        self.get_active(chat_id)
            .map(|cell| cell.lock_recover().last_used_at)
    }

    /// Test seam: age the chat's "last used" clock.
    #[cfg(any(test, feature = "test-support"))]
    pub fn set_last_used_at_for_test(&self, chat_id: &str, at: i64) {
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().last_used_at = at;
        }
    }

    /// Exposed for tests — runs one idle-eviction pass immediately. The scanner
    /// reads the shared registry, so a transient scanner over the same registry is
    /// equivalent to the stored one (avoids holding the scanner Mutex across await).
    pub async fn scan_idle_sessions(&self) {
        let offloader: Arc<dyn crate::idle_scanner::IdleOffloader> =
            Arc::new(crate::idle_offload::ChatOffload::new(
                self.shared.active_chats.clone(),
                self.shared.permissions.clone(),
                self.shared.queued_refs.clone(),
                self.lifecycle.clone(),
                self.teardown.clone(),
            ));
        crate::idle_scanner::IdleSessionScanner::new(self.shared.active_chats.clone(), offloader)
            .scan()
            .await;
    }
}
