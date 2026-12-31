//! Delivering task results into a turn and flushing held messages at idle.

use std::sync::Arc;

use mainframe_types::orchestration::{QueuedTaskResult, TaskDelivery};

use crate::errors::PortError;
use crate::outbox::{OutboxEntry, OutboxKind, batch_body};
use crate::ports::ChatView;
use crate::recheck::Sorted;
use crate::service::OrchestrationService;
use crate::state::{ChatState, derive_state};

/// What one chat's flush leaves to do.
#[derive(Default)]
struct Flush {
    dropped_senders: Vec<String>,
    failed: bool,
}

impl OrchestrationService {
    /// Sends what is held for `chat_id` once it is idle, notices on their own,
    /// then flushes every chat that told something on the way: a sender whose
    /// message was dropped, or the parent of a task that ended undelivered.
    /// Either may be idle, with no other event coming to flush it on.
    pub(crate) async fn try_flush(&self, chat_id: &str) {
        let mut pending = vec![chat_id.to_string()];
        while let Some(target) = pending.pop() {
            if !self.outbox.has_for(&target) {
                continue;
            }
            let flush = self.flush_one(&target).await;
            pending.extend(flush.dropped_senders);
            if flush.failed {
                match self.fail_undeliverable(&target).await {
                    Ok(parent) => pending.extend(parent),
                    Err(err) => {
                        tracing::warn!(
                            chat_id = target,
                            error = %err,
                            "failed to end a task whose delivery failed",
                        );
                    }
                }
            }
        }
    }

    /// Flushes `chat_id` once its new worktree is set up: no event tells of that.
    pub(crate) fn flush_after_setup(self: &Arc<Self>, chat_id: &str) {
        let Some(setup) = self.port.awaits_setup(chat_id) else {
            return;
        };
        let (svc, chat_id) = (Arc::clone(self), chat_id.to_owned());
        tokio::spawn(async move {
            setup.await;
            svc.try_flush(&chat_id).await;
        });
    }

    /// One target's flush. `flush_lock` is not reentrant, so whatever it calls
    /// for next is left to the caller.
    async fn flush_one(&self, chat_id: &str) -> Flush {
        let _guard = self.flush_lock.lock().await;
        if self.is_held(chat_id) {
            return Flush::default();
        }
        self.flush_unheld(chat_id, false).await
    }

    /// Returns None for a missing result, or whether the result left the outbox.
    pub async fn retry_task_delivery(&self, chat_id: &str, entry_id: &str) -> Option<bool> {
        let _guard = self.flush_lock.lock().await;
        let entry = self.outbox.list_for(chat_id).into_iter().find(|entry| {
            entry.entry_id == entry_id && matches!(entry.kind, OutboxKind::TaskResult { .. })
        })?;
        if let Some(attempt) = entry.steer {
            self.steer_backoff.forget(&attempt.input_id);
        }
        self.flush_unheld(chat_id, true).await;
        Some(
            !self
                .outbox
                .list_for(chat_id)
                .iter()
                .any(|entry| entry.entry_id == entry_id),
        )
    }

    async fn flush_unheld(&self, chat_id: &str, results_only: bool) -> Flush {
        // A send would wait for the setup, with `flush_lock` taken from every chat.
        if self.port.awaits_setup(chat_id).is_some() {
            return Flush::default();
        }
        let chat = match self.port.chat(chat_id).await {
            Ok(chat) => chat,
            Err(err) => {
                tracing::warn!(chat_id, error = %err, "failed to read a chat with held messages");
                return Flush::default();
            }
        };
        self.drop_closed_reports(chat_id).await;
        // A steer that settles here is not sent again below.
        let idle = !chat.as_ref().is_some_and(|chat| chat.working);
        self.settle_steers(chat_id, idle).await;
        // Its held messages do not make a chat busy, so the outbox is ignored.
        let state = chat.as_ref().map(|chat| derive_state(chat, false));
        match (chat, state) {
            (Some(chat), Some(ChatState::Idle)) => self.deliver(&chat, results_only).await,
            (Some(chat), Some(ChatState::Working)) if chat.queued_only => {
                self.deliver(&chat, true).await
            }
            (Some(chat), Some(ChatState::Working))
                if !self.is_stopping(chat_id) && !self.credentials().has_waiter(chat_id) =>
            {
                self.deliver_running_results(&chat).await;
                Flush::default()
            }
            (None, _) | (_, Some(ChatState::Ended | ChatState::Archived)) if !results_only => {
                self.drop_held_messages(chat_id, |_| true).await;
                Flush::default()
            }
            _ => Flush::default(),
        }
    }

    async fn deliver(&self, target: &ChatView, results_only: bool) -> Flush {
        self.set_delivering(Some(&target.id));
        let Sorted {
            deliverable,
            unverified,
            dropped_senders,
        } = self.recheck_held(target, results_only).await;
        if !unverified.is_empty() {
            self.keep(target, unverified);
        }
        let (results, messages): (Vec<_>, Vec<_>) = deliverable
            .into_iter()
            .partition(|entry| matches!(entry.kind, OutboxKind::TaskResult { .. }));
        let failed_results = self.deliver_batch(target, results, true).await;
        let failed_messages = self.deliver_batch(target, messages, false).await;
        self.set_delivering(None);
        Flush {
            dropped_senders,
            failed: failed_results || failed_messages,
        }
    }

    async fn deliver_batch(
        &self,
        target: &ChatView,
        mut deliverable: Vec<OutboxEntry>,
        system: bool,
    ) -> bool {
        while !deliverable.is_empty() {
            let count = batch_len(&deliverable);
            // A task result's delivery is the queue's to record.
            if let Err(err) = self.send_batch(target, &deliverable[..count], system).await {
                tracing::warn!(
                    chat_id = target.id,
                    error = %err,
                    "outbox delivery failed; keeping entries",
                );
                self.keep(target, deliverable);
                return true;
            }
            deliverable.drain(..count);
        }
        false
    }

    async fn send_batch(
        &self,
        target: &ChatView,
        entries: &[OutboxEntry],
        system: bool,
    ) -> Result<(), PortError> {
        let body = batch_body(entries);
        if system {
            let title = entries
                .iter()
                .map(|entry| entry.preview.as_str())
                .collect::<Vec<_>>()
                .join(", ");
            let results = entries
                .iter()
                .filter_map(|entry| match &entry.kind {
                    OutboxKind::TaskResult { task_id } => Some(QueuedTaskResult {
                        task_id: task_id.clone(),
                        child_chat_id: entry.from_chat_id.clone(),
                    }),
                    _ => None,
                })
                .collect::<Vec<_>>();
            self.port
                .send_task_result(&target.id, &body, &title, &results)
                .await
        } else {
            self.port.send(&target.id, &body).await
        }
    }

    /// Puts taken entries back for the target's next turn. Held first: putting
    /// them back announces the chat, and that event would retry right away,
    /// for as long as the delivery keeps failing.
    fn keep(&self, target: &ChatView, entries: Vec<OutboxEntry>) {
        self.hold(&target.id);
        self.outbox.restore(entries);
    }

    /// Drops what `matches` of the messages held for `chat_id` and records it on the task
    /// results among them: one left owed would be queued again by the next daemon.
    pub(crate) async fn drop_held_messages(
        &self,
        chat_id: &str,
        matches: impl Fn(&OutboxEntry) -> bool,
    ) -> usize {
        let dropped = self.outbox.take_matching(chat_id, matches);
        self.set_delivery(&dropped, TaskDelivery::Dropped).await;
        dropped.len()
    }
}

/// How many of `entries` go out as one message. A notice goes alone: the
/// transcript shows a message as one notice.
fn batch_len(entries: &[OutboxEntry]) -> usize {
    let notice =
        |entry: &OutboxEntry| matches!(entry.kind, OutboxKind::Notice | OutboxKind::Waiting { .. });
    entries
        .iter()
        .position(notice)
        .unwrap_or(entries.len())
        .max(1)
}

#[cfg(test)]
#[path = "flush_tests.rs"]
mod tests;
