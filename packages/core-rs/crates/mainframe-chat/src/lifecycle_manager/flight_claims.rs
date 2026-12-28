//! Offload/send/history single-flight claims. A child module of
//! `lifecycle_manager` so it can reach the private
//! `Guards` machinery without making any of it
//! crate-visible.
//!
//! Every method here is `pub(crate)`: only `chat_manager` (this crate's other
//! module) and `idle_offload` call them. `SendGuard`'s return type must match
//! that visibility exactly, or rustc's `private_interfaces` lint would flag a
//! `pub` fn leaking a less-visible type — see the module docs on `SendGuard`.

use super::*;

pub(crate) type HistoryRead = Result<crate::message_cache::SharedHistory, String>;
pub(crate) type HistoryResult = std::sync::OnceLock<HistoryRead>;

impl ChatLifecycleManager {
    pub(crate) fn chats_in_flight(&self) -> std::collections::HashSet<String> {
        let guards = self.guards.lock_recover();
        guards
            .starting
            .keys()
            .into_iter()
            .chain(guards.sending.keys().cloned())
            .chain(guards.maintenance.keys())
            .collect()
    }

    pub(crate) fn is_starting(&self, chat_id: &str) -> bool {
        self.guards.lock_recover().starting.contains_key(chat_id)
    }

    pub(crate) async fn claim_start(&self, chat_id: &str) -> StartSlot {
        loop {
            let (blocked, after) = {
                let g = self.guards.lock_recover();
                if g.closing.contains_key(chat_id) {
                    return StartSlot::Closing;
                } else if let Some(waiter) = g
                    .offloading
                    .get(chat_id)
                    .or_else(|| g.maintenance.get(chat_id))
                {
                    (waiter, None)
                } else {
                    match g.starting.claim(chat_id) {
                        Ok(claim) => return StartSlot::Claimed(claim),
                        Err(waiter) => (waiter, Some(StartSlot::Joined)),
                    }
                }
            };
            blocked.wait().await;
            if let Some(after) = after {
                return after;
            }
        }
    }

    pub(crate) fn try_claim_maintenance(&self, chat_id: &str) -> Option<MaintenanceClaim> {
        let flight = {
            let g = self.guards.lock_recover();
            if g.restoring.contains_key(chat_id)
                || g.loading.contains_key(chat_id)
                || g.starting.contains_key(chat_id)
                || g.interrupting.contains_key(chat_id)
                || g.history.contains_key(chat_id)
                || g.offloading.contains_key(chat_id)
                || g.sending.get(chat_id).copied().unwrap_or(0) > 0
            {
                return None;
            }
            g.maintenance.claim(chat_id).ok()?
        };
        let claim = MaintenanceClaim {
            claim: Some(flight),
            shared: self.shared.clone(),
            chat_id: chat_id.to_owned(),
        };
        if !self.reserve_unless_turn_running(chat_id) {
            return None;
        }
        // A send registers before it reads the reservation, so one that
        // registered after the check above either sees it or is seen here.
        let g = self.guards.lock_recover();
        (g.sending.get(chat_id).copied().unwrap_or(0) == 0).then_some(claim)
    }

    // Under the cell lock the sink also starts a turn under, so a reservation never lands on a running turn.
    fn reserve_unless_turn_running(&self, chat_id: &str) -> bool {
        let cell = self.shared.active(chat_id);
        let active = cell.as_ref().map(|cell| cell.lock_recover());
        let running = active.as_ref().is_some_and(|active| {
            crate::chat_manager::shared::is_working(&active.chat)
                || active.turn_started_at.is_some()
                || active.running_since_ms.is_some()
        });
        if !running {
            let mut reserved = self.shared.maintenance.reserved.lock_recover();
            reserved.insert(chat_id.to_owned());
        }
        !running
    }

    /// Step 1 of the offload sequence (plan "Design"): claim the offload slot
    /// for `chat_id`, or refuse when the chat has any loading, starting,
    /// interrupting, history, or send activity, or an offload already claimed
    /// it. The check and the claim happen in the SAME critical section so a
    /// concurrent `begin_send`/`load_chat`/etc. can't slip in between them.
    pub(crate) fn try_claim_offload(&self, chat_id: &str) -> Option<FlightClaim> {
        let g = self.guards.lock_recover();
        let busy = g.maintenance.contains_key(chat_id)
            || g.loading.contains_key(chat_id)
            || g.starting.contains_key(chat_id)
            || g.interrupting.contains_key(chat_id)
            || g.history.contains_key(chat_id)
            || g.sending.get(chat_id).copied().unwrap_or(0) > 0;
        if busy {
            return None;
        }
        g.offloading.claim(chat_id).ok()
    }

    /// Wait out an in-flight offload before reading registry/cache state
    /// (`load_chat`, `start_chat`, `get_messages`).
    pub(crate) async fn await_offload(&self, chat_id: &str) {
        loop {
            let waiting = {
                let g = self.guards.lock_recover();
                g.offloading
                    .get(chat_id)
                    .or_else(|| g.maintenance.get(chat_id))
            };
            let Some(waiting) = waiting else {
                return;
            };
            waiting.wait().await;
        }
    }

    /// Register an in-flight send for `chat_id`. Waits out any offload
    /// already in flight, then registers, re-looping if a fresh offload won
    /// the race in between — so the returned guard's registration is always
    /// visible to `try_claim_offload`'s busy check (or this call waited for
    /// that offload to finish first).
    pub(crate) async fn begin_send(self: &Arc<Self>, chat_id: &str) -> SendGuard {
        loop {
            let waiting = {
                let mut g = self.guards.lock_recover();
                match g.offloading.get(chat_id) {
                    Some(n) => Some(n),
                    None => {
                        *g.sending.entry(chat_id.to_string()).or_insert(0) += 1;
                        None
                    }
                }
            };
            match waiting {
                Some(n) => n.wait().await,
                None => {
                    // Registering a send is a use.
                    self.touch(chat_id);
                    return SendGuard {
                        lifecycle: self.clone(),
                        chat_id: chat_id.to_string(),
                    };
                }
            }
        }
    }

    fn end_send(&self, chat_id: &str) {
        // A send ending is also a use: without this, a long turn whose
        // `begin_send` registration predates the idle threshold would look idle
        // the instant the guard drops.
        self.touch(chat_id);
        let mut g = self.guards.lock_recover();
        if let Some(count) = g.sending.get_mut(chat_id) {
            *count -= 1;
            if *count == 0 {
                g.sending.remove(chat_id);
            }
        }
    }

    pub(crate) async fn claim_history(&self, chat_id: &str) -> Option<FlightClaim> {
        self.claim_history_result(chat_id)
            .await
            .ok()
            .map(|(claim, _)| claim)
    }

    pub(crate) async fn claim_history_result(
        &self,
        chat_id: &str,
    ) -> Result<(FlightClaim, Arc<HistoryResult>), Option<HistoryRead>> {
        loop {
            let (maintenance, flight) = {
                let mut g = self.guards.lock_recover();
                if let Some(waiter) = g.maintenance.get(chat_id) {
                    (Some(waiter), None)
                } else {
                    let flight = match g.history.claim(chat_id) {
                        Ok(claim) => {
                            g.history_results
                                .retain(|_, result| result.strong_count() > 0);
                            let result = Arc::new(HistoryResult::new());
                            g.history_results
                                .insert(chat_id.to_owned(), Arc::downgrade(&result));
                            Ok((claim, result))
                        }
                        Err(waiter) => {
                            let result = g
                                .history_results
                                .get(chat_id)
                                .and_then(std::sync::Weak::upgrade);
                            Err((waiter, result))
                        }
                    };
                    (None, Some(flight))
                }
            };
            if let Some(waiter) = maintenance {
                waiter.wait().await;
                continue;
            }
            match flight {
                Some(Ok(claim)) => return Ok(claim),
                Some(Err((waiter, result))) => {
                    waiter.wait().await;
                    return Err(result.and_then(|result| result.get().cloned()));
                }
                None => continue,
            }
        }
    }

    /// Pass-through to the shared emit (enrich-on-emit for
    /// `ChatUpdated`/`ChatCreated`; a no-op enrichment for anything else,
    /// including `ChatOffloaded`) — lets `idle_offload` broadcast without
    /// needing its own copy of the shared state.
    pub(crate) fn emit_event(&self, event: DaemonEvent) {
        self.shared.emit(event);
    }
}

/// RAII send registration (`ChatLifecycleManager::begin_send`): decrements the
/// in-flight count on drop so an early return (`?`, the worktree-missing
/// early-out in `send_message`) can't leak the count and permanently block
/// offload for that chat.
pub(crate) struct SendGuard {
    lifecycle: Arc<ChatLifecycleManager>,
    chat_id: String,
}

impl Drop for SendGuard {
    fn drop(&mut self) {
        self.lifecycle.end_send(&self.chat_id);
    }
}

#[cfg(test)]
#[path = "flight_claims_tests.rs"]
mod tests;

pub(crate) struct MaintenanceClaim {
    claim: Option<FlightClaim>,
    shared: Arc<ChatShared>,
    chat_id: String,
}

impl Drop for MaintenanceClaim {
    fn drop(&mut self) {
        self.shared
            .maintenance
            .requests
            .lock_recover()
            .remove(&self.chat_id);
        self.shared
            .maintenance
            .reserved
            .lock_recover()
            .remove(&self.chat_id);
        self.claim.take();
        self.shared.schedule_maintenance_drain(&self.chat_id);
    }
}
