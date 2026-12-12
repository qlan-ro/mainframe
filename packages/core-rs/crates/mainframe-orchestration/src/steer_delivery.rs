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
//! got is recorded delivered, so the result reaches the parent once. A
//! transcript that cannot be read keeps the steer stalled, and is read again
//! on a backoff (`steer_backoff`), never on the outbox updates it causes.

use mainframe_types::orchestration::TaskDelivery;

use crate::outbox::{OutboxEntry, OutboxKind, SteerAttempt, batch_body};
use crate::ports::{ChatView, SteerOutcome, SteerReceipt};
use crate::service::OrchestrationService;

/// A provider input id no other message shares: what the provider's receipt,
/// replay or transcript entry names.
fn new_input_id(body: &str) -> String {
    use base64::Engine as _;
    use rand::Rng as _;
    let mut bytes = [0u8; 16];
    rand::rng().fill_bytes(&mut bytes);
    let id = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    format!("mf-steer-v2-{id}-{}", fingerprint(&id, body))
}

// An acknowledgement can remove a sibling before a text-only provider confirms the batch.
fn fingerprint(salt: &str, body: &str) -> String {
    use base64::Engine as _;
    use sha2::{Digest, Sha256};
    let digest = Sha256::new()
        .chain_update(salt)
        .chain_update(body)
        .finalize();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..16])
}

pub fn matches_steer_text(input_id: &str, outstanding: &str, text: &str) -> bool {
    if let Some(record) = input_id.strip_prefix("mf-steer-v2-")
        && let Some((salt, suffix)) = record.split_at_checked(22)
        && let Some(expected) = suffix.strip_prefix('-')
    {
        return fingerprint(salt, text) == expected;
    }
    !outstanding.is_empty() && text == outstanding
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
        let body = batch_body(&entries);
        let input_id = new_input_id(&body);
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
            .steer_task_result(&target.id, &body, &input_id)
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
    /// one). An unsettled steer stays in the outbox throughout, and is only
    /// changed in place: each change reaches the event loop, which flushes
    /// again.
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
                SteerReceipt::Lost => {
                    self.outbox.mark_unconfirmed(target, &attempt.input_id);
                    if idle && self.steer_backoff.due(&attempt.input_id) {
                        self.reconcile_attempt(target, &attempt.input_id).await;
                    }
                }
            }
        }
    }

    /// The provider's transcript decides a steer that lost its receipt. A
    /// read that fails leaves the steer stalled until its backoff runs out.
    async fn reconcile_attempt(&self, target: &str, input_id: &str) {
        let body = self.outbox.attempt_body(target, input_id);
        let received = self.port.provider_received(target, input_id, &body).await;
        if let Err(err) = &received {
            tracing::warn!(chat_id = target, error = %err, "failed to read the provider transcript; keeping the steer unconfirmed");
            self.steer_backoff.failed(target, input_id);
            return;
        }
        self.steer_backoff.forget(input_id);
        let mut entries = self.outbox.take_attempt(target, input_id);
        if matches!(received, Ok(true)) {
            tracing::info!(
                chat_id = target,
                input_id,
                "steer found in the provider transcript"
            );
            self.set_delivery(&entries, TaskDelivery::Delivered).await;
            return;
        }
        tracing::info!(
            chat_id = target,
            input_id,
            "steer never reached the provider; delivering at idle"
        );
        self.clear_attempt(&task_ids(&entries)).await;
        for entry in &mut entries {
            entry.steer = None;
        }
        self.defer(entries);
    }

    /// Flushes each target whose failed transcript read may be retried.
    pub(crate) async fn retry_stalled_steers(&self) {
        let mut targets: Vec<String> = Vec::new();
        for (target, input_id) in self.steer_backoff.expired() {
            let unsettled = self
                .outbox
                .steer_attempts(&target)
                .iter()
                .any(|attempt| attempt.input_id == input_id);
            if !unsettled {
                self.steer_backoff.forget(&input_id);
            } else if !targets.contains(&target) {
                targets.push(target);
            }
        }
        for target in targets {
            self.try_flush(&target).await;
        }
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

#[cfg(test)]
#[path = "steer_retry_tests.rs"]
mod retry_tests;
