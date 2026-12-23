//! Delivering task results into a turn and flushing held messages at idle.

use mainframe_types::orchestration::{QueuedTaskResult, TaskDelivery};

use crate::errors::PortError;
use crate::outbox::{OutboxEntry, OutboxKind, batch_body};
use crate::policy::check_ceiling;
use crate::ports::ChatView;
use crate::service::OrchestrationService;
use crate::state::{AgentMessageKind, ChatState, derive_state, wrap_agent_message};

/// What one chat's flush leaves to do.
#[derive(Default)]
struct Flush {
    dropped_senders: Vec<String>,
    failed: bool,
}

/// A chat's held messages, by what may happen to them now.
#[derive(Default)]
struct Sorted {
    deliverable: Vec<OutboxEntry>,
    /// The sender could not be read, so neither delivered nor dropped.
    unverified: Vec<OutboxEntry>,
    dropped_senders: Vec<String>,
}

impl OrchestrationService {
    /// Sends everything held for `chat_id` as one message once it is idle,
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
        let chat = match self.port.chat(chat_id).await {
            Ok(chat) => chat,
            Err(err) => {
                tracing::warn!(chat_id, error = %err, "failed to read a chat with held messages");
                return Flush::default();
            }
        };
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
                self.drop_held_messages(chat_id).await;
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
        } = self.recheck_ceiling(target, results_only).await;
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
        deliverable: Vec<OutboxEntry>,
        system: bool,
    ) -> bool {
        match self.send_batch(target, &deliverable, system).await {
            // A task result's delivery is the queue's to record.
            Ok(()) => false,
            Err(err) => {
                tracing::warn!(
                    chat_id = target.id,
                    error = %err,
                    "outbox delivery failed; keeping entries",
                );
                self.keep(target, deliverable);
                true
            }
        }
    }

    async fn send_batch(
        &self,
        target: &ChatView,
        entries: &[OutboxEntry],
        system: bool,
    ) -> Result<(), PortError> {
        if entries.is_empty() {
            return Ok(());
        }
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

    /// Takes everything held for `target` and re-checks each queued `chat_send`
    /// against the ceiling, last checked when it was sent: either chat's mode
    /// may have changed since. Task results and notices always pass: neither
    /// drives the target.
    async fn recheck_ceiling(&self, target: &ChatView, results_only: bool) -> Sorted {
        let mut sorted = Sorted::default();
        let entries = if results_only {
            self.outbox.take_task_results_for(&target.id)
        } else {
            self.outbox.take_ready_for(&target.id)
        };
        for entry in entries {
            let passes = match entry.kind {
                OutboxKind::Send => {
                    self.sender_still_passes_ceiling(&entry.from_chat_id, target)
                        .await
                }
                OutboxKind::TaskResult { .. } | OutboxKind::Notice => Ok(true),
            };
            match passes {
                Ok(true) => sorted.deliverable.push(entry),
                Ok(false) => {
                    tracing::warn!(
                        chat_id = target.id,
                        from_chat_id = entry.from_chat_id,
                        entry_id = entry.entry_id,
                        "queued chat_send dropped: sender no longer passes the ceiling \
                         at delivery time"
                    );
                    self.notify_send_dropped(target, &entry);
                    sorted.dropped_senders.push(entry.from_chat_id);
                }
                Err(err) => {
                    tracing::warn!(
                        chat_id = target.id,
                        from_chat_id = entry.from_chat_id,
                        error = %err,
                        "failed to read a held message's sender; keeping the message"
                    );
                    sorted.unverified.push(entry);
                }
            }
        }
        sorted
    }

    /// Drops everything held for `chat_id` and records it on the task results
    /// among them: one left owed would be queued again by the next daemon.
    pub(crate) async fn drop_held_messages(&self, chat_id: &str) -> usize {
        let dropped = self.outbox.take_for(chat_id);
        self.set_delivery(&dropped, TaskDelivery::Dropped).await;
        dropped.len()
    }

    /// Whether `sender_id` may still reach `target` under the ceiling, read
    /// fresh at delivery time. A sender that is gone cannot be verified, so
    /// it reads as refused rather than assumed safe.
    async fn sender_still_passes_ceiling(
        &self,
        sender_id: &str,
        target: &ChatView,
    ) -> Result<bool, PortError> {
        let sender = self.port.chat(sender_id).await?;
        Ok(sender.is_some_and(|s| check_ceiling(&s.privileges(), &target.privileges()).is_ok()))
    }

    /// Reports a dropped queued `Send` back to its sender, as a `Notice`
    /// entry: it rides the same outbox (delivered next time the sender goes
    /// idle), but is never itself subject to the ceiling re-check — it is
    /// infrastructure reporting on a `Send`, not one.
    fn notify_send_dropped(&self, target: &ChatView, entry: &OutboxEntry) {
        let note = format!(
            "Your queued message to {} was not delivered: that chat's \
             permission mode changed and no longer allows this chat to reach it.",
            chat_name(target)
        );
        let body = wrap_agent_message(&target.id, AgentMessageKind::Dropped, &note);
        self.outbox.push(
            &entry.from_chat_id,
            &target.id,
            OutboxKind::Notice,
            body,
            &note,
        );
    }
}

/// Without angle brackets: a title must not close the message's own tag.
fn chat_name(chat: &ChatView) -> String {
    let title = chat.title.as_deref().unwrap_or_default();
    let words = title.replace(['<', '>'], " ");
    let name = words.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        "an untitled chat".to_string()
    } else {
        format!("“{name}”")
    }
}
