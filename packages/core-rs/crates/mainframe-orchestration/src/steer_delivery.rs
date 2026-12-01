//! Task results steered into a running parent turn, settled exactly once.
//!
//! A steer is recorded on its tasks (`TaskStore::set_steer_attempt`) under a
//! fresh provider input id before it is sent, and settles only on the
//! provider's receipt:
//!
//! - the adapter's own answer when it gives one (Codex `turn/steer`);
//! - else the replay of the input id (Claude reads a steer from stdin later,
//!   and may exit first), read through `OrchestrationPort::steer_receipt`;
//! - else, once the parent is idle, the provider's own transcript
//!   (`OrchestrationPort::provider_received`). That covers a receipt lost
//!   with the subprocess, a write that failed midway, and a steer the
//!   previous daemon sent before it died (`reconcile_tasks` restores those).
//!
//! A steer the provider never got falls back to the idle delivery, and one it
//! got is recorded delivered, so the result reaches the parent once.

use mainframe_types::orchestration::TaskDelivery;

use crate::outbox::{OutboxEntry, OutboxKind, SteerAttempt, batch_body};
use crate::ports::{ChatView, SteerOutcome, SteerReceipt};
use crate::service::OrchestrationService;

/// A provider input id no other message shares: what the provider's receipt,
/// replay or transcript entry names.
fn new_input_id() -> String {
    use base64::Engine as _;
    use rand::RngCore as _;
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    let id = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    format!("mf-steer-{id}")
}

pub(crate) fn task_ids(entries: &[OutboxEntry]) -> Vec<String> {
    entries
        .iter()
        .filter_map(|entry| match &entry.kind {
            OutboxKind::TaskResult { task_id } => Some(task_id.clone()),
            OutboxKind::Send | OutboxKind::Notice => None,
        })
        .collect()
}

impl OrchestrationService {
    /// Steers the task results `target`'s running turn may take.
    pub(crate) async fn deliver_running_results(&self, target: &ChatView) {
        let mut entries = self.outbox.take_steerable_results(&target.id);
        if entries.is_empty() {
            return;
        }
        let tasks = task_ids(&entries);
        let input_id = new_input_id();
        // Durable before the provider can see it: a daemon that dies after
        // the write still knows which input to look for.
        if let Err(err) = self.tasks.set_steer_attempt(&tasks, Some(&input_id)).await {
            tracing::warn!(chat_id = target.id, error = %err, "failed to record a steer; keeping results for idle delivery");
            self.defer(entries);
            return;
        }
        self.set_delivering(Some(&target.id));
        let outcome = self
            .port
            .steer_task_result(&target.id, &batch_body(&entries), &input_id)
            .await;
        self.set_delivering(None);
        tracing::info!(
            chat_id = target.id,
            input_id,
            ?outcome,
            "task results steered"
        );
        match outcome {
            SteerOutcome::Consumed => self.set_delivery(&entries, TaskDelivery::Delivered).await,
            SteerOutcome::Refused => {
                self.clear_attempt(&tasks).await;
                self.defer(entries);
            }
            SteerOutcome::AwaitingReceipt | SteerOutcome::Unconfirmed => {
                let awaiting = outcome == SteerOutcome::AwaitingReceipt;
                for entry in &mut entries {
                    entry.steer = Some(SteerAttempt {
                        input_id: input_id.clone(),
                        awaiting,
                    });
                }
                self.outbox.restore(entries);
            }
        }
    }

    /// Settles what can be settled of `target`'s unconfirmed steers. `idle`:
    /// the provider's transcript is final for them (no turn can still read
    /// one).
    pub(crate) async fn settle_steers(&self, target: &str, idle: bool) {
        for attempt in self.outbox.steer_attempts(target) {
            let receipt = if attempt.awaiting {
                self.port.steer_receipt(target, &attempt.input_id)
            } else {
                SteerReceipt::Lost
            };
            match receipt {
                SteerReceipt::Pending => {}
                SteerReceipt::Consumed => {
                    let entries = self.outbox.take_attempt(target, &attempt.input_id);
                    self.set_delivery(&entries, TaskDelivery::Delivered).await;
                }
                SteerReceipt::Lost if idle => self.reconcile_attempt(target, &attempt).await,
                SteerReceipt::Lost => self.mark_unconfirmed(target, &attempt),
            }
        }
    }

    /// The provider's transcript decides a steer that lost its receipt.
    async fn reconcile_attempt(&self, target: &str, attempt: &SteerAttempt) {
        let mut entries = self.outbox.take_attempt(target, &attempt.input_id);
        let tasks = task_ids(&entries);
        match self
            .port
            .provider_received(target, &attempt.input_id, &tasks)
            .await
        {
            Ok(true) => {
                tracing::info!(
                    chat_id = target,
                    input_id = attempt.input_id,
                    "steer found in the provider transcript"
                );
                self.set_delivery(&entries, TaskDelivery::Delivered).await;
            }
            Ok(false) => {
                tracing::info!(
                    chat_id = target,
                    input_id = attempt.input_id,
                    "steer never reached the provider; delivering at idle"
                );
                self.clear_attempt(&tasks).await;
                for entry in &mut entries {
                    entry.steer = None;
                }
                self.defer(entries);
            }
            Err(err) => {
                tracing::warn!(chat_id = target, error = %err, "failed to read the provider transcript; keeping the steer unconfirmed");
                for entry in &mut entries {
                    if let Some(steer) = &mut entry.steer {
                        steer.awaiting = false;
                    }
                }
                self.outbox.restore(entries);
            }
        }
    }

    fn mark_unconfirmed(&self, target: &str, attempt: &SteerAttempt) {
        let mut entries = self.outbox.take_attempt(target, &attempt.input_id);
        for entry in &mut entries {
            if let Some(steer) = &mut entry.steer {
                steer.awaiting = false;
            }
        }
        self.outbox.restore(entries);
    }

    async fn clear_attempt(&self, tasks: &[String]) {
        if let Err(err) = self.tasks.set_steer_attempt(tasks, None).await {
            tracing::warn!(error = %err, "failed to clear a settled steer attempt");
        }
    }

    /// Back in the outbox for the target's idle delivery.
    fn defer(&self, mut entries: Vec<OutboxEntry>) {
        for entry in &mut entries {
            entry.deferred = true;
        }
        self.outbox.restore(entries);
    }
}

#[cfg(test)]
#[path = "steer_delivery_tests.rs"]
mod tests;
