//! Idle whole-chat offload: the full release sequence the scanner
//! (`idle_scanner.rs`) drives per candidate. Rather than only killing the CLI
//! process, it releases the chat as one unit.
//!
//! "Offloaded" stores no new state: after step 4 the chat has no registry
//! cell and no cache entry, so the next `load_chat` reloads its transcript
//! fresh (the existing cold-load path) and the next `send_message` respawns
//! via `--resume`.

use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{AdapterSession, BoxFuture};
use mainframe_types::chat::QueuedMessageRef;
use mainframe_types::events::DaemonEvent;
use tracing::{info, warn};

use crate::chat_manager::Registry;
use crate::chat_teardown::{ChatTeardown, TeardownMode};
use crate::idle_scanner::{IDLE_THRESHOLD_MS, IdleOffloader, idle_since};
use crate::lifecycle_manager::ChatLifecycleManager;
use crate::permission_manager::PermissionManager;

/// The offload sequence for one `ChatManager`, built once
/// from the same shared `Arc`s the manager already holds (registry, cache,
/// permissions, queued refs, lifecycle, event handler) and stored as a trait
/// object so `IdleSessionScanner`'s periodic task needs no `Weak<ChatManager>`.
pub struct ChatOffload {
    active_chats: Registry,
    permissions: Arc<Mutex<PermissionManager>>,
    queued_refs: Arc<Mutex<Vec<QueuedMessageRef>>>,
    lifecycle: Arc<ChatLifecycleManager>,
    teardown: Arc<ChatTeardown>,
    threshold_ms: i64,
}

impl ChatOffload {
    pub(crate) fn new(
        active_chats: Registry,
        permissions: Arc<Mutex<PermissionManager>>,
        queued_refs: Arc<Mutex<Vec<QueuedMessageRef>>>,
        lifecycle: Arc<ChatLifecycleManager>,
        teardown: Arc<ChatTeardown>,
    ) -> Self {
        Self::with_threshold(
            active_chats,
            permissions,
            queued_refs,
            lifecycle,
            teardown,
            IDLE_THRESHOLD_MS,
        )
    }

    /// Test seam: a chat idle relative to the real wall clock past a tiny
    /// threshold behaves exactly like a chat idle 2+ hours past the real one,
    /// so tests inject a small threshold rather than a fake clock.
    pub(crate) fn with_threshold(
        active_chats: Registry,
        permissions: Arc<Mutex<PermissionManager>>,
        queued_refs: Arc<Mutex<Vec<QueuedMessageRef>>>,
        lifecycle: Arc<ChatLifecycleManager>,
        teardown: Arc<ChatTeardown>,
        threshold_ms: i64,
    ) -> Self {
        Self {
            active_chats,
            permissions,
            queued_refs,
            lifecycle,
            teardown,
            threshold_ms,
        }
    }

    async fn try_offload(&self, chat_id: &str) {
        let Some(delegation) = self.reserve_delegation(chat_id).await else {
            return;
        };
        // Step 1: claim the offload slot, or skip — a concurrent load/start/
        // send/interrupt/history-read (or a second scan pass, AC5) already
        // owns this chat.
        let Some(claim) = self.lifecycle.try_claim_offload(chat_id) else {
            return;
        };

        // Step 2: re-check everything now that the slot is claimed (a race
        // between candidate selection and this claim must resolve in favor of
        // staying live). `session_handle` is itself an `Option`: a
        // session-less, never-spawned, or already-exited handle is a valid,
        // eligible offload — only the OUTER `None` means "skip".
        let Some(session_handle) = self.recheck(chat_id) else {
            return;
        };

        // Step 3: kill the CLI process, if one was ever spawned. Harmless
        // no-op on an unspawned/already-exited handle (Established facts:
        // `ClaudeSession::kill`/Codex `kill` both return `Ok` with no child).
        if let Some(session) = &session_handle
            && let Err(err) = session.kill().await
        {
            warn!(error = ?err, chat_id, "keeping chat because shutdown failed");
            return;
        }
        self.lifecycle.orchestration().revoke(chat_id);
        drop(delegation);

        // Step 4: drop the registry cell, the cache entry, and per-chat
        // bookkeeping (see `TeardownMode::Offload` for what survives). Do NOT
        // emit `ChatEnded` here (Design): that would tell the chat surface a
        // possibly-on-screen chat's facade session ended.
        let clearing_snapshot = self.active_chats.get(chat_id).and_then(|cell| {
            let guard = cell.value().lock_recover();
            (guard.chat.adapter_id == "claude").then(|| {
                let mut chat = guard.chat.clone();
                chat.process_state = Some(None);
                chat
            })
        });
        self.teardown.clear(chat_id, TeardownMode::Offload);
        if let Some(chat) = clearing_snapshot {
            self.lifecycle
                .emit_event(DaemonEvent::ChatUpdated { chat, reason: None });
        }

        // Step 5: tell the chat surface, which drops the facade's revision
        // log, the one copy of the history the teardown cannot reach. Still
        // under the claim, so a resume that follows sees the hub's decision.
        self.lifecycle.notify_display_released(chat_id);

        // Step 6: release the slot, then broadcast.
        drop(claim);
        info!(chat_id, "released chat");
        self.lifecycle.emit_event(DaemonEvent::ChatOffloaded {
            chat_id: chat_id.to_string(),
        });
    }

    async fn reserve_delegation(&self, chat_id: &str) -> Option<Box<dyn Send>> {
        let codex = self
            .active_chats
            .get(chat_id)?
            .value()
            .lock_recover()
            .chat
            .adapter_id
            == "codex";
        if codex {
            self.lifecycle
                .orchestration()
                .reserve_idle_close(chat_id)
                .await
        } else {
            Some(Box::new(()))
        }
    }

    /// Step 2's re-check, covering session-less/unspawned cells too. The OUTER
    /// `Option` is the skip signal: `None` means some condition still blocks
    /// offload, and the caller has already claimed the offload slot and must
    /// release it itself. `Some(handle)` means every condition holds (idle past
    /// the threshold per `idle_since`, not Working, no pending permission, no
    /// queued message); `handle` itself is `None` for a cell with no session
    /// (or one that never spawned) — that is a valid, eligible offload, not a
    /// skip.
    fn recheck(&self, chat_id: &str) -> Option<Option<Arc<dyn AdapterSession>>> {
        let cell = self.active_chats.get(chat_id)?.value().clone();
        let (session, last_used_at, process_state, codex_busy, codex) = {
            let guard = cell.lock_recover();
            let codex = guard.chat.adapter_id == "codex";
            (
                guard.session.clone(),
                guard.last_used_at,
                guard.chat.process_state,
                codex
                    && (guard.running_since_ms.is_some()
                        || guard.turn_started_at.is_some()
                        || !guard.chat.orchestration.active_child_ids.is_empty()
                        || guard.chat.orchestration.has_running_delegated_task),
                codex,
            )
        };
        // A long-running tool may produce no provider activity while the turn is still live.
        if process_state == Some(Some(mainframe_types::chat::ProcessState::Working))
            || codex_busy
            || session
                .as_ref()
                .is_some_and(|session| session.is_spawned() && session.blocks_idle_offload())
        {
            return None;
        }
        let last = idle_since(session.as_ref(), last_used_at)?;
        let idle_before = now_ms() - self.threshold_ms;
        if last >= idle_before {
            return None;
        }
        if self.permissions.lock_recover().has_pending(chat_id) {
            return None;
        }
        if self
            .queued_refs
            .lock_recover()
            .iter()
            .any(|r| r.chat_id == chat_id)
        {
            return None;
        }
        if codex && self.protected_by_viewer(chat_id, &cell, idle_before) {
            return None;
        }
        if session.as_ref().is_some_and(|session| {
            session.is_spawned() && !session.try_reserve_idle_close(idle_before)
        }) {
            return None;
        }
        Some(session)
    }

    fn protected_by_viewer(
        &self,
        chat_id: &str,
        cell: &Mutex<crate::types::ActiveChat>,
        idle_before: i64,
    ) -> bool {
        // The socket records view activity before it publishes the subscription.
        self.lifecycle.is_viewed(chat_id)
            || cell
                .lock_recover()
                .last_viewed_at
                .is_some_and(|at| at >= idle_before)
    }
}

impl IdleOffloader for ChatOffload {
    fn offload<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(self.try_offload(chat_id))
    }
}

use mainframe_types::time::now_ms;
