use super::*;
use crate::orchestration_hooks::OrchestrationSlot;
use mainframe_db::chats::{ResultTotals, TurnResult};
use mainframe_types::sync::LockExt as _;

#[cfg(test)]
pub(crate) type SharedHook = Box<dyn FnOnce(&ChatShared) + Send>;

pub(crate) struct ChatShared {
    pub(super) search_files: super::search_files::SearchFiles,
    pub(crate) deps: Arc<dyn ChatManagerDeps>,
    pub(crate) maintenance: crate::idle_compaction::MaintenanceState,
    pub(crate) manager: std::sync::OnceLock<std::sync::Weak<ChatManager>>,
    /// The daemon is ending the agents itself.
    pub(crate) stopping: std::sync::atomic::AtomicBool,
    pub(crate) active_chats: Registry,
    pub(crate) messages: Arc<Mutex<MessageCache>>,
    pub(crate) permissions: Arc<Mutex<PermissionManager>>,
    pub(crate) queued_refs: QueuedRefs,
    pub(crate) queued_contexts: super::queued_context::QueuedContexts,
    /// Steered inputs, by chat and input id: true once the provider replayed one (`input_receipts.rs`).
    pub(crate) input_receipts: DashMap<String, bool>,
    pub(crate) active_queue_echoes: DashMap<String, super::maintenance_queue_write::QueueEcho>,
    pub(crate) queue_pauses: DashMap<String, String>,
    /// Stops on their way, per chat: none of its queued input goes out meanwhile.
    pub(crate) pending_stops: DashMap<String, usize>,
    pub(crate) pause_overrides: super::maintenance_queue_pause::PauseOverrides,
    pub(crate) queue_holds: DashMap<String, super::maintenance_queue_hold::QueueHold>,
    pub(crate) queue_write_gates:
        DashMap<String, Arc<Mutex<super::maintenance_queue_write::QueueWriteGate>>>,
    /// Ticks of every hold's recheck loop, so a test can count live loops.
    #[cfg(test)]
    pub(crate) hold_rechecks: std::sync::atomic::AtomicUsize,
    /// Runs once as Send now is about to take the write gate.
    #[cfg(test)]
    pub(crate) before_send_now_gate: Mutex<Option<SharedHook>>,
    pub(crate) orchestration: OrchestrationSlot,
    pub(crate) queue_grant: super::maintenance_queue_grant::GrantSlot,
    pub(crate) history_cache: Arc<HistorySnapshotCache>,
    pub(crate) viewers: std::sync::OnceLock<Arc<dyn crate::chat_viewers::ChatViewers>>,
    pub(crate) credential_waits:
        std::sync::OnceLock<Arc<dyn crate::credential_waits::CredentialWaits>>,
    pub(crate) history_failures: Mutex<HashMap<String, (tokio::time::Instant, String)>>,
    storage_errors: Mutex<HashMap<String, std::time::Instant>>,
    pub(crate) limits: crate::event_handler::Limits,
    /// The chats an automation step waits for.
    pub(crate) automation_steps: DashMap<String, ()>,
}

impl ChatShared {
    pub(crate) fn new(deps: Arc<dyn ChatManagerDeps>) -> Arc<Self> {
        Self::with_messages(deps, Arc::new(Mutex::new(MessageCache::new())))
    }

    /// `new`, over a caller-built message cache (a test's clocked cache).
    pub(crate) fn with_messages(
        deps: Arc<dyn ChatManagerDeps>,
        messages: Arc<Mutex<MessageCache>>,
    ) -> Arc<Self> {
        let history_cache = Arc::new(HistorySnapshotCache::new(deps.history_cache_dir().into()));
        Arc::new(Self {
            search_files: super::search_files::SearchFiles::new(deps.history_cache_dir()),
            deps,
            maintenance: Default::default(),
            manager: Default::default(),
            history_cache,
            stopping: Default::default(),
            active_chats: Arc::new(DashMap::new()),
            messages,
            permissions: Arc::new(Mutex::new(PermissionManager::new())),
            queued_refs: Arc::new(Mutex::new(Vec::new())),
            queued_contexts: Default::default(),
            input_receipts: DashMap::new(),
            active_queue_echoes: DashMap::new(),
            queue_pauses: DashMap::new(),
            pending_stops: DashMap::new(),
            pause_overrides: Default::default(),
            queue_holds: DashMap::new(),
            queue_write_gates: DashMap::new(),
            #[cfg(test)]
            hold_rechecks: Default::default(),
            #[cfg(test)]
            before_send_now_gate: Mutex::new(None),
            orchestration: OrchestrationSlot::default(),
            queue_grant: Default::default(),
            viewers: std::sync::OnceLock::new(),
            credential_waits: std::sync::OnceLock::new(),
            history_failures: Default::default(),
            storage_errors: Mutex::new(HashMap::new()),
            automation_steps: DashMap::new(),
            limits: Default::default(),
        })
    }

    pub(crate) fn handle_queued_processed(&self, chat_id: &str, uuid: &str) {
        let removed = {
            let mut guard = self.queued_refs.lock_recover();
            guard
                .iter()
                .position(|r| r.chat_id == chat_id && r.uuid == uuid)
                .map(|i| guard.remove(i))
        };
        if let Some(r) = removed {
            info!(
                chat_id,
                uuid,
                message_id = r.message_id,
                "CLI processed queued message"
            );
        }
    }

    pub(crate) fn clear_exited_queue_refs(
        &self,
        chat_id: &str,
        retained: &std::collections::HashSet<String>,
    ) {
        let mut guard = self.queued_refs.lock_recover();
        let before = guard.len();
        guard.retain(|r| r.chat_id != chat_id || retained.contains(&r.message_id));
        let removed = before - guard.len();
        drop(guard);
        if removed > 0 {
            info!(chat_id, removed, "cleared queued refs for exited chat");
        }
    }

    /// Whether a client is viewing the chat (`chat_viewers.rs`).
    pub(crate) fn is_viewed(&self, chat_id: &str) -> bool {
        self.viewers.get().is_some_and(|v| v.is_viewed(chat_id))
    }

    /// Whether a task of the chat's process runs. A command recovered after a restart has no such process.
    pub(crate) fn has_live_tasks(&self, chat_id: &str) -> bool {
        let live = self.deps.tracker_list_live(chat_id);
        live.iter().any(|task| task.recovered != Some(true))
    }

    /// The live registry cell for `chat_id`, if the chat is active.
    pub(crate) fn active(&self, chat_id: &str) -> Option<Arc<Mutex<ActiveChat>>> {
        self.active_chats.get(chat_id).map(|e| e.value().clone())
    }

    /// Record that `chat_id`'s turn is running and return its start: the
    /// existing stamp when the turn was already recorded (a re-announcement
    /// never moves it), else now. `None` when the chat has no live cell.
    pub(crate) fn stamp_turn_running(&self, chat_id: &str) -> Option<i64> {
        let cell = self.active(chat_id)?;
        let mut guard = cell.lock_recover();
        Some(
            *guard
                .running_since_ms
                .get_or_insert_with(mainframe_types::time::now_ms),
        )
    }

    /// A `TurnStarted` surface event carrying the stamped start.
    pub(crate) fn turn_started_event(
        &self,
        chat_id: &str,
    ) -> crate::chat_surface::ChatSurfaceEvent {
        crate::chat_surface::ChatSurfaceEvent::TurnStarted {
            chat_id: chat_id.to_string(),
            started_at_ms: self.stamp_turn_running(chat_id),
        }
    }

    /// The turn went idle: drop its start so the next turn gets its own.
    pub(crate) fn clear_turn_running(&self, chat_id: &str) {
        if let Some(cell) = self.active(chat_id) {
            cell.lock_recover().running_since_ms = None;
        }
    }

    /// The chat as the live cell knows it, else as the store has it.
    pub(crate) fn chat_or_db(&self, chat_id: &str) -> Option<Chat> {
        self.active(chat_id)
            .map(|c| c.lock_recover().chat.clone())
            .or_else(|| storage_event!(self, Some(chat_id); self.deps.chats_get(chat_id), None))
    }

    pub(crate) fn update_and_emit(
        &self,
        chat: Chat,
        patch: &ChatPatch,
    ) -> Result<(), mainframe_types::seam_error::SeamError> {
        self.prepare_update(&chat.id, patch)?.emit(chat, None);
        Ok(())
    }
}

#[must_use]
pub(crate) struct PendingChatUpdate<'a> {
    shared: &'a ChatShared,
}

impl PendingChatUpdate<'_> {
    pub(crate) fn emit(
        self,
        chat: Chat,
        reason: Option<mainframe_types::events::ChatUpdatedReason>,
    ) {
        self.shared.emit(DaemonEvent::ChatUpdated { chat, reason });
    }
}

impl ChatShared {
    pub(crate) fn prepare_update(
        &self,
        chat_id: &str,
        patch: &ChatPatch,
    ) -> Result<PendingChatUpdate<'_>, mainframe_types::seam_error::SeamError> {
        self.deps
            .chats_update(chat_id, patch)
            .inspect_err(|error| self.report_storage_error(Some(chat_id), error))?;
        Ok(PendingChatUpdate { shared: self })
    }

    pub(crate) fn best_effort<T>(
        &self,
        chat_id: &str,
        result: Result<T, mainframe_types::seam_error::SeamError>,
        fallback: T,
    ) -> T {
        result.unwrap_or_else(|error| {
            self.report_storage_error(Some(chat_id), &error);
            fallback
        })
    }

    pub(crate) fn prepare_live_update(
        &self,
        chat_id: &str,
        patch: &ChatPatch,
    ) -> PendingChatUpdate<'_> {
        self.best_effort(chat_id, self.deps.chats_update(chat_id, patch), ());
        PendingChatUpdate { shared: self }
    }

    pub(crate) fn prepare_claude_result(
        &self,
        chat_id: &str,
        session_id: &str,
        turn: &TurnResult,
    ) -> (PendingChatUpdate<'_>, Option<ResultTotals>) {
        let result = self.deps.record_claude_result(chat_id, session_id, turn);
        let totals = self.best_effort(chat_id, result.map(Some), None);
        (PendingChatUpdate { shared: self }, totals)
    }

    pub(crate) fn report_storage_error(
        &self,
        chat_id: Option<&str>,
        error: &mainframe_types::seam_error::SeamError,
    ) {
        tracing::error!(%error, chat_id, "chat storage operation failed");
        let now = std::time::Instant::now();
        let mut errors = self.storage_errors.lock_recover();
        errors.retain(|_, last| now.duration_since(*last).as_secs() < 10);
        if errors.contains_key(chat_id.unwrap_or_default()) {
            return;
        }
        errors.insert(chat_id.unwrap_or_default().to_owned(), now);
        drop(errors);
        self.emit(DaemonEvent::Error {
            chat_id: chat_id.map(str::to_owned),
            error: "Mainframe couldn’t save or read this session".into(),
        });
    }
}

#[cfg(test)]
mod storage_tests {
    use super::*;

    #[test]
    fn storage_errors_are_limited_per_chat_and_resume_after_ten_seconds() {
        let deps = crate::test_support::FakeDeps::arc();
        let shared = ChatShared::new(deps.clone());
        let error = mainframe_types::seam_error::SeamError::msg("private sqlite error");
        shared.report_storage_error(Some("a"), &error);
        shared.report_storage_error(Some("a"), &error);
        shared.report_storage_error(Some("b"), &error);
        assert_eq!(deps.events().len(), 2);
        shared.storage_errors.lock_recover().insert(
            "a".into(),
            std::time::Instant::now() - std::time::Duration::from_secs(11),
        );
        shared.report_storage_error(Some("a"), &error);
        let events = deps.events().into_iter();
        let ids: Vec<_> = events
            .map(|event| match event {
                DaemonEvent::Error { chat_id, .. } => chat_id.unwrap(),
                _ => panic!("expected error"),
            })
            .collect();
        assert_eq!(ids, ["a", "b", "a"]);
    }
}
