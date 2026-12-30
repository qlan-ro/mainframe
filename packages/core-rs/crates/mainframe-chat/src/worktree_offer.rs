//! Pending worktree switch offers, per chat.
//!
//! A chat records the worktrees it has already seen — by path *and* identity, so
//! a worktree rebuilt at a path it once knew still counts as new. Triggers from
//! the session sink coalesce into a rescan of `git worktree list`; anything the
//! chat has not seen that clears the eligibility gates becomes a pending offer
//! broadcast to that chat's subscribers. Every scan updates the record, so the
//! comparison is against the previous worktree command rather than against chat
//! activation.
//!
//! Detection is main-thread-only: Claude diverts subagent tool blocks to
//! `on_subagent_child` before the sink ever sees them, so a `git worktree add`
//! run inside a subagent stays invisible until the next top-level tool call
//! triggers a rescan. Offers are keyed by path, so nothing is lost but latency.
//!
//! This module owns the sync offer state machine; `rescan` owns the async half
//! that fills it.

use mainframe_types::sync::LockExt as _;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard};

use mainframe_types::events::DaemonEvent;
use mainframe_types::http_status::{HttpStatus, StatusKind};
use mainframe_types::worktree_offer::{WorktreeOfferOutcome, WorktreeSwitchOffer};

use crate::chat_manager::ChatShared;
use crate::config_manager::ConfigError;

mod rescan;

pub type NowFn = Arc<dyn Fn() -> i64 + Send + Sync>;

/// Errors surfaced by the offer routes; the messages cross the wire verbatim.
#[derive(Debug, thiserror::Error)]
pub enum OfferError {
    #[error(transparent)]
    Store(#[from] mainframe_types::seam_error::SeamError),
    #[error("No pending worktree offer for that path")]
    NotPending,
    #[error("A worktree switch is already in progress")]
    SwitchInProgress,
    #[error(
        "Finish or stop the current response and answer any open request before switching worktrees"
    )]
    ChatBusy,
    #[error("Worktree no longer exists")]
    Vanished,
    /// Rebinding the chat onto the accepted worktree failed.
    #[error(transparent)]
    Rebind(#[from] ConfigError),
}

impl HttpStatus for OfferError {
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::Store(_) => StatusKind::Internal,
            OfferError::SwitchInProgress | OfferError::ChatBusy => StatusKind::Conflict,
            OfferError::NotPending | OfferError::Vanished => StatusKind::BadRequest,
            OfferError::Rebind(err) => err.status_kind(),
        }
    }
}

#[derive(Default)]
struct ChatOffers {
    seed_generation: Arc<()>,
    /// The worktrees a scan has already seen, by path and identity. `None` until
    /// the chat's first scan, which seeds it defensively.
    baseline: Option<rescan::Identities>,
    pending: BTreeMap<String, WorktreeSwitchOffer>,
    rescanning: bool,
    rescan_queued: bool,
    /// Target path of the in-flight switch — the only switch guard there is.
    switching: Option<Arc<str>>,
}

pub struct WorktreeOfferRegistry {
    shared: Arc<ChatShared>,
    now: NowFn,
    state: Mutex<HashMap<String, ChatOffers>>,
}

pub(crate) struct AcceptClaim<'a> {
    registry: &'a WorktreeOfferRegistry,
    chat_id: &'a str,
    path: Arc<str>,
}

impl Drop for AcceptClaim<'_> {
    fn drop(&mut self) {
        if let Some(chat) = self.registry.lock().get_mut(self.chat_id)
            && chat
                .switching
                .as_ref()
                .is_some_and(|path| Arc::ptr_eq(path, &self.path))
        {
            chat.switching = None;
        }
    }
}

impl WorktreeOfferRegistry {
    pub(crate) fn new(shared: Arc<ChatShared>) -> Self {
        Self::with_clock(shared, Arc::new(mainframe_types::time::now_ms))
    }

    pub(crate) fn with_clock(shared: Arc<ChatShared>, now: NowFn) -> Self {
        Self {
            shared,
            now,
            state: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, ChatOffers>> {
        self.state.lock_recover()
    }

    pub fn snapshot(&self, chat_id: &str) -> Vec<WorktreeSwitchOffer> {
        let state = self.lock();
        let Some(chat) = state.get(chat_id) else {
            return Vec::new();
        };
        let mut offers: Vec<WorktreeSwitchOffer> = chat.pending.values().cloned().collect();
        offers.sort_by_key(|offer| offer.detected_at);
        offers
    }

    #[cfg(test)]
    pub(crate) fn seed_pending_for_test(&self, chat_id: &str, worktree_path: &str) {
        let offer = WorktreeSwitchOffer {
            chat_id: chat_id.to_string(),
            worktree_path: worktree_path.to_string(),
            branch_name: None,
            detected_at: 1,
        };
        self.lock()
            .entry(chat_id.to_string())
            .or_default()
            .pending
            .insert(worktree_path.to_string(), offer);
    }

    /// Permanent: the path lands in the chat's dismissed column, so it survives
    /// a restart and never becomes an offer again.
    pub fn dismiss(&self, chat_id: &str, worktree_path: &str) -> Result<(), OfferError> {
        {
            let mut state = self.lock();
            let chat = state.get_mut(chat_id).ok_or(OfferError::NotPending)?;
            if !chat.pending.contains_key(worktree_path) {
                return Err(OfferError::NotPending);
            }
            // Dismissing mid-rebind would strand the accept and file the chat's
            // brand-new worktree in its own dismissed set.
            if chat.switching.as_deref() == Some(worktree_path) {
                return Err(OfferError::SwitchInProgress);
            }
            chat.pending.remove(worktree_path);
        }
        self.shared
            .deps
            .add_dismissed_worktree(chat_id, worktree_path)?;
        self.shared.emit(resolved_event(
            chat_id,
            worktree_path,
            WorktreeOfferOutcome::Dismissed,
        ));
        Ok(())
    }

    /// Claims the one switch slot. The offer stays pending: a rebind that fails
    /// must leave the user something to retry.
    pub(crate) fn claim_accept<'a>(
        &'a self,
        chat_id: &'a str,
        worktree_path: &str,
    ) -> Result<(WorktreeSwitchOffer, AcceptClaim<'a>), OfferError> {
        let mut state = self.lock();
        let chat = state.get_mut(chat_id).ok_or(OfferError::NotPending)?;
        let offer = chat
            .pending
            .get(worktree_path)
            .cloned()
            .ok_or(OfferError::NotPending)?;
        if chat.switching.is_some() {
            return Err(OfferError::SwitchInProgress);
        }
        let path: Arc<str> = worktree_path.into();
        chat.switching = Some(path.clone());
        Ok((
            offer,
            AcceptClaim {
                registry: self,
                chat_id,
                path,
            },
        ))
    }

    pub fn expire(&self, chat_id: &str, worktree_path: &str) {
        self.resolve(chat_id, worktree_path, WorktreeOfferOutcome::Expired);
    }

    /// The single source of `resolved{accepted}` — a rebind counts as an accept
    /// however it was initiated, and a rebind nobody offered stays silent.
    pub(crate) fn on_binding_changed(&self, chat_id: &str, worktree_path: Option<&str>) {
        if let Some(chat) = self.lock().get_mut(chat_id) {
            chat.seed_generation = Arc::new(());
        }
        if let Some(worktree_path) = worktree_path {
            self.resolve(chat_id, worktree_path, WorktreeOfferOutcome::Accepted);
        }
    }

    fn resolve(&self, chat_id: &str, worktree_path: &str, outcome: WorktreeOfferOutcome) {
        let removed = {
            let mut state = self.lock();
            state
                .get_mut(chat_id)
                .is_some_and(|chat| chat.pending.remove(worktree_path).is_some())
        };
        if removed {
            self.shared
                .emit(resolved_event(chat_id, worktree_path, outcome));
        }
    }

    /// Drops the chat's state on teardown so the map stays bounded.
    pub fn forget(&self, chat_id: &str) {
        self.lock().remove(chat_id);
    }
}

fn resolved_event(
    chat_id: &str,
    worktree_path: &str,
    outcome: WorktreeOfferOutcome,
) -> DaemonEvent {
    DaemonEvent::WorktreeOfferResolved {
        chat_id: chat_id.to_string(),
        worktree_path: worktree_path.to_string(),
        outcome,
    }
}

#[cfg(test)]
#[path = "worktree_offer_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "worktree_offer_cancel_tests.rs"]
mod cancel_tests;
