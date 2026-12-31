//! Scans for idle chats: whole-chat offload (`idle_offload.rs`) after two hours,
//! or on the next scan for a finished session an agent started, and the display
//! release after the user's idle setting (`idle_release.rs`).

use mainframe_types::sync::LockExt as _;
use std::sync::Arc;
#[cfg(test)]
use std::sync::Mutex;

#[cfg(test)]
use dashmap::DashMap;
use mainframe_adapter_api::{AdapterSession, BoxFuture};
use tokio::task::JoinHandle;
use tracing::debug;

#[cfg(test)]
use crate::types::ActiveChat;

/// 2 hours.
pub const IDLE_THRESHOLD_MS: i64 = 2 * 60 * 60 * 1000;
/// 1 minute: the display release's setting is counted in minutes.
pub const IDLE_SCAN_INTERVAL_MS: u64 = 60 * 1000;

use crate::chat_manager::{Registry, is_agents_own, shared::is_working};
pub use crate::idle_release::DisplayReleaser;
use crate::idle_release::{SeenViewed, release_registry};

type NowFn = Arc<dyn Fn() -> i64 + Send + Sync>;

/// The offload half of the scan (`idle_offload::ChatOffload`, wired as a trait
/// object so the scanner's periodic task needs no `Weak<ChatManager>`). Given a
/// candidate chat id, re-checks everything and either offloads it or no-ops.
pub trait IdleOffloader: Send + Sync {
    fn offload<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()>;
}

/// Periodically offloads chats idle longer than the threshold, and an agent's
/// finished sessions without that wait, removing their CLI process, daemon
/// cache, and registry cell as one unit. The chat record and `claudeSessionId`
/// are untouched, so the next user message re-spawns via `--resume`.
pub struct IdleSessionScanner {
    active_chats: Registry,
    offloader: Arc<dyn IdleOffloader>,
    releaser: Option<Arc<dyn DisplayReleaser>>,
    seen_viewed: SeenViewed,
    threshold_ms: i64,
    interval_ms: u64,
    now: NowFn,
    handle: Option<JoinHandle<()>>,
}

impl IdleSessionScanner {
    pub fn new(active_chats: Registry, offloader: Arc<dyn IdleOffloader>) -> Self {
        Self::with_config(
            active_chats,
            offloader,
            IDLE_THRESHOLD_MS,
            IDLE_SCAN_INTERVAL_MS,
            Arc::new(now_ms),
        )
    }

    pub fn with_config(
        active_chats: Registry,
        offloader: Arc<dyn IdleOffloader>,
        threshold_ms: i64,
        interval_ms: u64,
        now: NowFn,
    ) -> Self {
        Self {
            active_chats,
            offloader,
            releaser: None,
            seen_viewed: SeenViewed::default(),
            threshold_ms,
            interval_ms,
            now,
            handle: None,
        }
    }

    /// Also release idle chats' display state on every scan.
    pub fn with_releaser(mut self, releaser: Arc<dyn DisplayReleaser>) -> Self {
        self.releaser = Some(releaser);
        self
    }

    pub fn start(&mut self) {
        if self.handle.is_some() {
            return;
        }
        let pass = self.pass();
        let period = std::time::Duration::from_millis(self.interval_ms);
        self.handle = Some(tokio::spawn(async move {
            let mut ticker = tokio::time::interval(period);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            // First tick fires immediately; skip it to mirror setInterval (fires
            // after the first period, not at t=0).
            ticker.tick().await;
            loop {
                ticker.tick().await;
                pass.run().await;
            }
        }));
    }

    pub fn stop(&mut self) {
        if let Some(handle) = self.handle.take() {
            handle.abort();
        }
    }

    pub async fn scan(&self) {
        self.pass().run().await;
    }

    fn pass(&self) -> ScanPass {
        ScanPass {
            active_chats: self.active_chats.clone(),
            offloader: self.offloader.clone(),
            releaser: self.releaser.clone(),
            seen_viewed: self.seen_viewed.clone(),
            threshold_ms: self.threshold_ms,
            now: self.now.clone(),
        }
    }
}

/// One scan: offload first (it drops everything), then release the display
/// state of the chats that stay.
struct ScanPass {
    active_chats: Registry,
    offloader: Arc<dyn IdleOffloader>,
    releaser: Option<Arc<dyn DisplayReleaser>>,
    seen_viewed: SeenViewed,
    threshold_ms: i64,
    now: NowFn,
}

impl ScanPass {
    async fn run(&self) {
        scan_registry(
            &self.active_chats,
            self.offloader.as_ref(),
            self.threshold_ms,
            &self.now,
        )
        .await;
        if let Some(releaser) = &self.releaser {
            release_registry(
                &self.active_chats,
                releaser.as_ref(),
                &self.seen_viewed,
                &self.now,
            )
            .await;
        }
    }
}

/// Whether the chat still has a process to release, a departing one included.
pub(crate) fn holds_process(session: Option<&Arc<dyn AdapterSession>>) -> bool {
    session.is_some_and(|session| session.is_spawned() || session.is_closing())
}

/// Whether a finished session's process may go before the threshold. Without an
/// activity clock (ACP) it may not: its provider can hold work Mainframe can't see.
pub(crate) fn may_release_early(session: Option<&Arc<dyn AdapterSession>>) -> bool {
    holds_process(session) && session.is_some_and(|session| session.last_activity_at().is_some())
}

/// The single idle-eligibility rule, shared by
/// `select_idle_candidates` and `ChatOffload::recheck`: a spawned session's
/// idle clock (also for a closing session) is `session.last_activity_at()` alone (unchanged —
/// `None` means "always active", exactly as before). Everything else — no
/// session at all, or a session handle that never spawned (a failed spawn, a
/// REST `/resume` that never started, or one whose process already exited) —
/// is eligible too, timed by `last_used_at` (bumped by `touch` on every use),
/// widened to the session's own activity time if it happens to report one.
/// Returns `None` only when the chat must never be considered idle (a
/// spawned session with no activity tracking).
pub fn idle_since(session: Option<&Arc<dyn AdapterSession>>, last_used_at: i64) -> Option<i64> {
    if let Some(session) = session.filter(|_| holds_process(session)) {
        return session.last_activity_at();
    }
    let session_activity = session.and_then(|s| s.last_activity_at());
    Some(match session_activity {
        Some(activity) => last_used_at.max(activity),
        None => last_used_at,
    })
}

/// Candidate selection is a pure read of the registry, with no I/O
/// and no chat-state mutation. A chat qualifies when `idle_since` (which
/// covers both a spawned session and a session-less/unspawned cell) reports
/// an idle clock past `threshold_ms`, or at once when it is an agent's own
/// session at rest that `may_release_early`. Every other check (an undelivered
/// result, a pending permission, in-flight activity) belongs to the offload's
/// own re-check, so a race between this read and that re-check (AC4) always
/// resolves in favor of NOT offloading a chat that woke up.
pub fn select_idle_candidates(active_chats: &Registry, now: i64, threshold_ms: i64) -> Vec<String> {
    active_chats
        .iter()
        .filter_map(|entry| {
            let (session, last_used_at, agents_own) = {
                let guard = entry.value().lock_recover();
                let agents_own = is_agents_own(&guard.chat) && !is_working(&guard.chat);
                (guard.session.clone(), guard.last_used_at, agents_own)
            };
            if agents_own && may_release_early(session.as_ref()) {
                return Some(entry.key().clone());
            }
            let last = idle_since(session.as_ref(), last_used_at)?;
            if now - last <= threshold_ms {
                return None;
            }
            Some(entry.key().clone())
        })
        .collect()
}

async fn scan_registry(
    active_chats: &Registry,
    offloader: &dyn IdleOffloader,
    threshold_ms: i64,
    now: &NowFn,
) {
    let candidates = select_idle_candidates(active_chats, now(), threshold_ms);
    for chat_id in candidates {
        debug!(chat_id, "offload candidate");
        offloader.offload(&chat_id).await;
    }
}

use mainframe_types::time::now_ms;

#[cfg(test)]
#[path = "idle_scanner_tests.rs"]
mod tests;
